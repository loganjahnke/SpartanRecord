import moment from "moment";
import { Debugger } from "../Objects/Helpers/Debugger";
import { Appearance } from "../Objects/Model/Appearance";
import { CSRS } from "../Objects/Model/CSRS";
import { Player } from "../Objects/Model/Player";
import { ServiceRecord } from "../Objects/Model/ServiceRecord";
import { ServiceRecordType } from "./SCData";
import { CSRSchema } from "./Schemas/CSRSchema";
import { AutocodeMap, AutocodeMedal, HaloDotAPIPlaylist, HaloDotAPISeason, AutocodeTeam, HaloDotAPICategory, HaloDotAPIStoreOffering, HaloDotAPIStore } from "./Schemas/AutocodeMetadata";
import { ServiceRecordSchema } from "./Schemas/ServiceRecordSchema";
import axios from "axios";
import { PlayerMatchWithOddsSchema } from "./Schemas/PlayerMatchSchema";
import { MatchSchema } from "./Schemas/MatchSchema";
import { PlaylistWeights } from "../Objects/Pieces/PlaylistWeights";
import { HaloDotAPIClip, HaloDotAPIClips } from "./Schemas/HaloDotAPIClip";
import { CareerRankSchema } from "./Schemas/CareerRankSchema";
import { AllSeasons } from "../Objects/Helpers/AllSeasons";
import { SCFirebase } from "./SCFirebase";
import { GetAppCheckHeaders } from "./AppCheck";
import { Leaderboard343 } from "../Objects/Model/Leaderboard343";

/** The URL of the API */
const API_URL = "https://sr-nextjs.vercel.app/api/halodotapi";

export class SCPostman
{
	/** Called when the API refuses a request because too many were sent */
	public OnRateLimited?: () => void;

	/** The rate limit check in progress, shared by requests that fail at the same time */
	private __rateLimitCheck?: Promise<boolean>;

	private __playlists: HaloDotAPIPlaylist[];
	private __playlistWeights: Map<string, PlaylistWeights>;
	private __version: string;
	private __firebase: SCFirebase;

	constructor(firebase: SCFirebase) 
	{
		this.__playlists = [];
		this.__playlistWeights = new Map<string, PlaylistWeights>();
		this.__version = "";
		this.__firebase = firebase;
	}

	/**
	 * Gets the player from HaloDotAPI
	 * @param gamertag the gamertag
	 * @param season the season identifier
	 * @param oldSR the old service record
	 * @returns the player
	 */
	public async GetPlayer(gamertag: string, season?: string, oldSR?: ServiceRecord): Promise<Player>
	{
		const player = new Player(gamertag);

		// See if anything has updated
		if (!season)
		{
			const newSR = await this.GetServiceRecord(player);
			if (SCPostman.__isFailedServiceRecord(player.serviceRecordData))
			{
				// Fall back to the cached player so callers don't overwrite good data with empty data
				await this.__firebase.GetPlayer(player);
				if (player.serviceRecord.IsEmpty()) { player.serviceRecord.error = "Could not load player"; }
				return player;
			}

			if (newSR.matchesPlayed === oldSR?.matchesPlayed)
			{
				return player;
			}

			await Promise.all([
				this.GetAppearance(player), 
				this.GetCSRS(player, season),
				this.GetCareerRank(player)
			]).catch(error => {
				player.serviceRecord.error = error?.message ?? "Could not load player";
			});

			return player;
		}

		// Season specifics, service record only
		await Promise.all([
			this.GetServiceRecord(player, season),
		]).catch(error => {
			player.serviceRecord.error = error?.message ?? "Could not load player";
		});
		return player;
	}

	/**
	 * Gets the player from GruntDotAPI
	 * @param player the player to update
	 * @param season the season identifier
	 * @returns the player
	 */
	public async UpdatePlayer(player: Player, season?: string): Promise<void>
	{
		if (!player.gamertag) { return; }

		const currMatchesPlayed = player.serviceRecord?.matchesPlayed ?? 0;

		// See if anything has updated
		if (!season)
		{
			const currSR = player.serviceRecord;
			const newSR = await this.GetServiceRecord(player);
			if (SCPostman.__isFailedServiceRecord(player.serviceRecordData))
			{
				// Keep what we already had, only show an error if that was nothing
				if (currSR && !currSR.IsEmpty()) { player.serviceRecord = currSR; }
				else { player.serviceRecord.error = "Could not load player"; }
				return;
			}

			if (newSR.matchesPlayed === currMatchesPlayed)
			{
				// Get Career Rank if it's currently empty
				await Promise.all([
					this.GetCareerRank(player)
				]).catch(error => {
					player.serviceRecord.error = error?.message ?? "Could not load player";
				});

				return;
			}

			await Promise.all([
				this.GetAppearance(player), 
				this.GetCSRS(player, season),
				this.GetCareerRank(player)
			]).catch(error => {
				player.serviceRecord.error = error?.message ?? "Could not load player";
			});

			return;
		}

		// Season specifics, service record only
		await Promise.all([
			this.GetServiceRecord(player, season),
		]).catch(error => {
			player.serviceRecord.error = error?.message ?? "Could not load player";
		});

		return;
	}

	/**
	 * Gets the player from HaloDotAPI for leaderboard population
	 * @param gamertag the gamertag
	 * @returns the player
	 */
	public async GetPlayerForLeaderboard(gamertag: string): Promise<Player>
	{
		const player = new Player(gamertag);
		await Promise.all([this.GetServiceRecord(player), this.GetCSRS(player)]).catch(error => {
			player.serviceRecord.error = error?.message ?? "Could not load player";
		});
		return player;
	}

	//#region MMR and CSRS
	/**
	 * Gets the MMR of the gamertag
	 * @param player the player to get the MMR of
	 */
	public async GetMMR(_player: Player): Promise<void>
	{
		
	}

	/**
	 * Gets the player's CSRS
	 * @param player the player
	 * @param season the CSR season identifier
	 */
	public async GetCSRS(player: Player, season?: string | null): Promise<void>
	{
		Debugger.Print("SCPostman", "GetCSRS()", player.gamertag);

		if (!season) 
		{
			season = await this.__firebase.GetCurrentCSRSeason();
		}
		if (!season) { return; }

		const csrsData = await this.__fetch(`/games/halo-infinite/stats/multiplayer/players/${player.gamertag}/csrs?season_csr=${season}`) as CSRSchema;
		
		if (!csrsData || !csrsData.data) { return; }
		player.csrs = csrsData.data.map(iter => new CSRS(iter));
	}
	//#endregion

	//#region Career Rank
	/**
	 * Sets the career rank for the player object
	 * @param player the player
	 */
	public async GetCareerRank(player: Player): Promise<void>
	{
		Debugger.Print("SCPostman", "GetCareerRank()", player.gamertag);
		const careerRankData = await this.__fetch(`/games/halo-infinite/stats/multiplayer/players/${player.gamertag}/career-rank`) as CareerRankSchema;
		if (careerRankData?.data) { player.careerRank = careerRankData; }
	}
	//#endregion

	//#region Appearance
	/**
	 * Gets the gamertag's appearance from Firebase
	 * @param player the player to set the appearance of
	 * @returns the appearance
	 */
	public async GetAppearance(player: Player): Promise<void>
	{
		Debugger.Print("SCPostman", "GetAppearance()", player.gamertag);
		player.appearanceData = await this.__getPlayerAppearanceFromHaloDotAPI(player.gamertag);
		player.appearance = new Appearance(player.appearanceData);
	}
	//#endregion
 
	//#region Service Record
	/**
	 * Gets the service record for the gamertag from Autocode
	 * @param player the gamertag to get the service record of
	 * @param season the season identifier
	 * @param playlistId the playlist ID
	 * @param categoryId the category ID
	 * @param type the type of service record to get
	 * @returns the service record for the gamertag
	 */
	public async GetServiceRecord(player: Player, season?: string, playlistId?: string, categoryId?: string, type?: ServiceRecordType): Promise<ServiceRecord>
	{
		player.serviceRecordData = await this.GetServiceRecordData(player, season, playlistId, categoryId, type);
		player.serviceRecord = new ServiceRecord(player.serviceRecordData);
		return player.serviceRecord;
	}

	/**
	 * Gets the service record for the gamertag from Autocode
	 * @param player the gamertag to get the service record of
	 * @param season the season identifier
	 * @param playlistId the playlist ID
	 * @param categoryId the category ID
	 * @param type the type of service record to get
	 * @returns the service record for the gamertag
	 */
	public async GetServiceRecordData(player: Player, season?: string, playlistId?: string, categoryId?: string, type?: ServiceRecordType): Promise<ServiceRecordSchema>
	{
		Debugger.Print("SCPostman", "GetServiceRecordData()", player.gamertag);
		return await this.__getServiceRecordFromHaloDotAPI(player.gamertag, season, playlistId, categoryId, type);
	}

	/**
	 * Gets the previous seasons' service records for the gamertag from Autocode
	 * @param player the player to get the service records of
	 * @param seasons the season identifiers
	 * @returns the service records for the player
	 */
	public async GetOldSeasonsStats(player: Player, seasons: string[]): Promise<ServiceRecordSchema[]>
	{
		if (!seasons || seasons.length === 0) { return []; }

		Debugger.Print("SCPostman", "GetOldSeasonsStats()", player.gamertag);
		
		const srData: ServiceRecordSchema[] = [];
		for (let i = 0; i < seasons.length - 1; i++)
		{
			srData.push(await this.__getServiceRecordFromHaloDotAPI(player.gamertag, seasons[i]));
		}
		
		return srData;
	}

	/**
	 * Gets the current season's service record for the gamertag from Autocode
	 * @param player the player to get the current season's service record of
	 * @param currentSeason the current season identifier
	 * @returns the service record for the player
	 */
	public async GetCurrSeasonStats(player: Player, currentSeason: string): Promise<ServiceRecordSchema>
	{
		Debugger.Print("SCPostman", "GetCurrSeasonStats()", player.gamertag);
		return this.__getServiceRecordFromHaloDotAPI(player.gamertag, currentSeason);
	}
	//#endregion
 
	//#region Filters
	/**
	 * Gets the maps
	 */
	public async GetMaps(): Promise<AutocodeMap[]>
	{
		Debugger.Print("SCPostman", "GetMaps()");
		const result = await this.__fetch("/games/halo-infinite/metadata/multiplayer/maps");
		return (result?.data ?? []) as AutocodeMap[];
	}

	/**
	 * Gets the playlists
	 */
	public async GetPlaylists(): Promise<HaloDotAPIPlaylist[]>
	{
		if (this.__playlists && this.__playlists.length > 0) 
		{ 
			Debugger.Print("SCPostman", "GetPlaylists()", "Cache");
			return this.__playlists; 
		}

		Debugger.Print("SCPostman", "GetPlaylists()", "Hit");

		const result = await this.__fetch("/games/halo-infinite/metadata/multiplayer/playlists");
		const playlists = (result?.data ?? []) as HaloDotAPIPlaylist[];

		for (const playlist of playlists)
		{
			if (playlist.id === "0299adc1-f07a-4b6c-8126-0c35ac2fa08d")
			{
				playlist.name = "Last Spartan Standing (Event)";
			}
			else if (playlist.id === "edfef3ac-9cbe-4fa2-b949-8f29deafd483")
			{
				playlist.name = "Ranked Arena (Open Crossplay)";
			}
			else if (playlist.id === "f7f30787-f607-436b-bdec-44c65bc2ecef")
			{
				playlist.name = "Ranked Arena (Solo-Duo Controller)";
			}
			else if (playlist.id === "f7eb8c71-fedb-4696-8c0f-96025e285ffd")
			{
				playlist.name = "Ranked Arena (Solo-Duo MnK)";
			}
		}

		this.__playlists = playlists;
		return playlists;
	}

	/**
	 * Gets the playlist weights
	 */
	public async GetPlaylistWeights(): Promise<Map<string, PlaylistWeights>>
	{
		if (this.__playlistWeights && this.__playlistWeights.size > 0) { return this.__playlistWeights; }

		const playlists = await this.GetPlaylists();
		const playlistWeights = new Map<string, PlaylistWeights>();

		for (const playlist of playlists)
		{
			playlistWeights.set(playlist.id, new PlaylistWeights(playlist));
		}

		this.__playlistWeights = playlistWeights;
		return playlistWeights;
	}

	/**
	 * Gets the game variants
	 */
	public async GetVariants(): Promise<HaloDotAPICategory[]>
	{
		Debugger.Print("SCPostman", "GetVariants()", "Hit");
		const result = await this.__fetch("/games/halo-infinite/metadata/multiplayer/modes/categories");
		return (result?.data ?? []) as HaloDotAPICategory[];
	}

	/**
	 * Gets the medals
	 */
	public async GetMedals(): Promise<AutocodeMedal[]>
	{
		Debugger.Print("SCPostman", "GetMedals()", "Hit");
		const result = await this.__fetch("/games/halo-infinite/metadata/multiplayer/medals");
		return (result?.data ?? []) as AutocodeMedal[];
	}

	/**
	 * Gets the teams
	 */
	public async GetTeams(): Promise<AutocodeTeam[]>
	{
		Debugger.Print("SCPostman", "GetTeams()", "Hit");
		const result = await this.__fetch("/games/halo-infinite/metadata/multiplayer/teams");
		return (result?.data ?? []) as AutocodeTeam[];
	}

	/**
	 * Gets the seasons
	 * @returns the seasons
	 */
	public async GetSeasons(): Promise<HaloDotAPISeason[]>
	{
		Debugger.Print("SCPostman", "GetSeasons()", "Cache");
		const result = AllSeasons; //await this.__fetch("/games/halo-infinite/metadata/multiplayer/seasons");
		return result.data as any as HaloDotAPISeason[];
	}

	/**
	 * Gets the store
	 * @returns the store items
	 */
	public async GetStore(): Promise<HaloDotAPIStoreOffering[]>
	{
		Debugger.Print("SCPostman", "GetStore()", "Hit");
		const result = await this.__fetch("/games/halo-infinite/stores/main") as HaloDotAPIStore;
		return result?.data?.offerings ?? [];
	}

	/**
	 * Gets the clips for a gamertag
	 * @returns the clips
	 */
	public async GetClips(gamertag: string): Promise<HaloDotAPIClip[]>
	{
		Debugger.Print("SCPostman", "GetClips()", "Hit");
		const result = await this.__fetch(`/games/halo-infinite/media/players/${gamertag}/clips`) as HaloDotAPIClips;
		return result?.data ?? [];
	}

	/**
	 * Gets the current season
	 * @returns the current season
	 */
	private async __getCurrentSeason(): Promise<HaloDotAPISeason | null>
	{
		const seasons = await this.GetSeasons();
		if (!seasons || seasons.length === 0) { return null; }
		return seasons[seasons.length - 1];
	}
	//#endregion

	 //#region Last Match
	/**
	 * Gets the last stored match ID in firebase
	 * @param gamertag the gamertag to get the last match ID of
	 * @returns the last match ID or "" if there is none
	 */
	public async GetLastMatchID(gamertag: string): Promise<string>
	{
		Debugger.Print("SCPostman", "GetLastMatchID()", gamertag);
		 
		const lastMatch = await this.GetPlayerMatches(gamertag, 1, 0);
		if (lastMatch && lastMatch.length > 0)
		{
			return lastMatch[0].id;
		}

		return "";
	}
	//#endregion

	//#region Matches
	/**
	 * Gets all the matches for a player for a given date
	 * @param gamertag the gamertag
	 * @param date the date
	 * @returns the array of matches from that day
	 */
	public async GetMatchesForDay(gamertag: string, date: Date): Promise<MatchSchema[]>
	{		  
		let loadedAllGamesForDay = false;
		let offset = 0;

		const matches: MatchSchema[] = [];
		
		while (!loadedAllGamesForDay)
		{
			Debugger.Print("SCPostman", "GetMatchesForDay()", `Gamertag: ${gamertag}, Offset: ${offset}`);

			const results = await this.GetMatchesForPlayer(gamertag, 25, offset);
			for (const r of results)
			{
				if (!r.data) { return matches; }

				const matchDate = new Date(r.data.started_at);
				if (moment(date.toDateString()).isAfter(matchDate.toDateString()))
				{
					loadedAllGamesForDay = true;
					break;
				}
				
				if (moment(date.toDateString()).isSame(matchDate.toDateString())) { matches.push(r); }
			}

			offset += 25;
			if (offset > 125) { return matches; } // too much data!
		} 

		return matches;
	}

	/**
	 * Gets the matches from HaloDotAPI for a specific gamertag
	 * @param gamertag the gamertag
	 * @param count the number of matches to get
	 * @param offset the offset
	 * @param customs get custom games?
	 * @param local get local games?
	 */
	public async GetPlayerMatches(gamertag: string, count: number, offset: number, customs?: boolean, local?: boolean): Promise<PlayerMatchWithOddsSchema[]>
	{
		Debugger.Print("SCPostman", "GetPlayerMatches()", "Hit");

		// Prepare params
		const typeParam = SCPostman.__param("type", customs ? "custom" : local ? "local" : "matchmaking");
		const countParam = SCPostman.__param("count", count, true);
		const offsetParam = SCPostman.__param("offset", offset, true);
		
		// Get matches
		const results = await this.__fetch(`/games/halo-infinite/stats/multiplayer/players/${gamertag}/matches${typeParam}${countParam}${offsetParam}`);
		if (!results?.data) { return []; }
		if (customs || local) { return results.data; }

		// Get playlists to see the likelihood of that match experience
		const odds = await this.GetPlaylistWeights();

		// Set the odds
		const matches = results.data as PlayerMatchWithOddsSchema[];
		for (const match of matches)
		{
			if (!odds.has(match.details.playlist.id)) { continue; }
			const weights = odds.get(match.details.playlist.id);

			const key = match.details.ugcgamevariant.name + " on " + match.details.map.name;
			if (!weights || !weights.odds.has(key)) { continue; }

			match.odds = weights.odds.get(key) ?? 0;
		}

		return matches;
	}

	/**
	 * This gets the AutocodeMatch array for the player given a count and offset. This method is slow, requires two requests
	 * @param gamertag the gamertag
	 * @param count the number of matches to load, max of 25
	 * @param offset the offset
	 */
	public async GetMatchesForPlayer(gamertag: string, count: number, offset: number): Promise<MatchSchema[]>
	{
		const playerMatches = await this.GetPlayerMatches(gamertag, count, offset);
		return await this.GetMatches(playerMatches.map(match => match.id));
	}

	/**
	 * Gets the match from HaloDotAPI
	 * @param id the match ID
	 */
	public async GetMatch(id: string): Promise<MatchSchema | undefined>
	{
		const matches = await this.GetMatches([id]);
		if (matches.length > 0)
		{
			return matches[0];
		}
	}

	/**
	 * Gets the matches from HaloDotAPI
	 * @param ids the match IDs
	 */
	public async GetMatches(ids: string[]): Promise<MatchSchema[]>
	{
		Debugger.Print("SCPostman", "GetMatches()", `Hit x${ids.length}`);
		const matches = await Promise.all(ids.map(id => this.__fetch(`/games/halo-infinite/stats/multiplayer/matches/${id}`)));
		return matches.filter(match => !!match?.data);
	}
	//#endregion

	//#region Leaderboards
	/**
	 * Gets the CSR leaderboard
	 * @param id the playlist ID, defaults to Ranked Arena
	 */
	public async GetCSRLeaderboard(id: string = "edfef3ac-9cbe-4fa2-b949-8f29deafd483"): Promise<Leaderboard343>
	{
		Debugger.Print("SCPostman", "GetCSRLeaderboard()", `Hit`);
		const details = await this.__fetch(`/games/halo-infinite/tooling/leaderboards/csr?playlist_id=${id}`);
		return new Leaderboard343(details);
	}
	//#endregion

	//#region Communication with Autocode
	/**
	 * Checks if a gamertag is a valid gamertag
	 * @param gamertag the gamertag
	 * @returns the gamertag in its official form if valid, empty string otherwise
	 */
	public async IsValidGamertag(gamertag: string): Promise<string>
	{
		Debugger.Print("SCPostman", "IsValidGamertag()", `Hit`);
		const details = await this.__fetch(`/tooling/xbox-network/players/${gamertag}/details`);
		return details?.data?.gamertag ?? "";
	}

	/**
	 * Gets the API version
	 */
	public async GetVersion(): Promise<string>
	{
		if (this.__version) 
		{ 
			Debugger.Print("SCPostman", "GetVersion()", `Cache`);
			return this.__version; 
		}
		
		Debugger.Print("SCPostman", "GetVersion()", `Hit`);
		const details = await this.__fetch("/tooling/api/details");
		this.__version = details?.data?.versions?.latest;
		return this.__version;
	}

	/**
	 * Gets the campaign record from HaloDotAPI for a specific gamertag
	 * @param gamertag the gamertag
	 * @returns JSON result of the campaign record for a gamertag
	 */
	private async __getSCampaignRecordFromHaloDotAPI(gamertag: string): Promise<any>
	{
		return await this.__fetch(`/games/halo-infinite/stats/campaign/players/${gamertag}/service-record`);
	}

	/**
	 * Gets the service record for the gamertag from Autocode
	 * @param gamertag the gamertag to get the service record of
	 * @param season the season identifier
	 * @param playlistId the playlist ID
	 * @param categoryId the category ID
	 * @param type the type of service record to get
	 * @returns the service record for the gamertag
	 */
	private async __getServiceRecordFromHaloDotAPI(gamertag: string, season?: string, playlistId?: string, categoryId?: string, type?: ServiceRecordType): Promise<ServiceRecordSchema>
	{
		let node = "";
		let filterParam = "";
		
		switch (type)
		{
			case ServiceRecordType.ranked:
				node = "matchmade";
				filterParam = SCPostman.__param("filter", "ranked");
				break;
			case ServiceRecordType.social:
				node = "matchmade";
				filterParam = SCPostman.__param("filter", "social");
				break;
			case ServiceRecordType.local:
				node = "non-matchmade";
				filterParam = SCPostman.__param("type", "local");
				break;
			case ServiceRecordType.custom:
				node = "non-matchmade";
				filterParam = SCPostman.__param("type", "custom");
				break;
			case ServiceRecordType.all:
			default:
				node = "matchmade";
				filterParam = SCPostman.__param("filter", "all");
				break;
		}

		const playlistParam = SCPostman.__param("playlist_id", playlistId, true);
		const seasonParam = SCPostman.__param("season_id", season, true);
		const categoryParam = SCPostman.__param("category_id", categoryId, true);

		return await this.__fetch(`/games/halo-infinite/stats/multiplayer/players/${gamertag}/service-record/${node}${filterParam}${playlistParam}${categoryParam}${seasonParam}`);
	}

	/**
	 * Gets the appearance from HaloDotAPI for a specific gamertag
	 * @param gamertag the gamertag
	 * @returns the URLs for the player appearance
	 */
	private async __getPlayerAppearanceFromHaloDotAPI(gamertag: string): Promise<any>
	{
		return await this.__fetch(`/games/halo-infinite/appearance/players/${gamertag}/spartan-id`);
	}
	//#endregion

	//#region Private Static
	/**
	 * Checks if the service record request failed
	 * @param data the raw service record response
	 * @returns true if there is no usable service record
	 */
	private static __isFailedServiceRecord(data?: ServiceRecordSchema): boolean
	{
		return !data || !!(data as any).error;
	}

	/**
	 * Fetches the JSON of a URL
	 * @param node the node to fetch
	 * @returns the JSON result
	 */
	private async __fetch(node: string): Promise<any>
	{
		node = encodeURIComponent(node);

		let config = {
			method: "get",
			maxBodyLength: Infinity,
			url: API_URL + "?path=" + node,
			headers: await GetAppCheckHeaders()
		};

		let result: any;
		try
		{
			result = await axios.request(config);
		}
		catch (error: any)
		{
			Debugger.AxiosError(node, error);
			if (await this.__isRateLimited(error)) { this.OnRateLimited?.(); }
		}

		if (result?.status === 200)
		{
			this.__firebase?.CountAPIUsage(1);
			Debugger.Print("SCPostman", "__fetch()", "Miss");
		}
		else
		{
			Debugger.Print("SCPostman", "__fetch()", "Cache");
		}

		return result?.data;
	}

	/**
	 * Checks if a request failed because too many were sent.
	 * Vercel's own 429 has no CORS headers, so the browser hides it and it looks like a network error.
	 * The rate limit only counts GETs, so if a HEAD gets through then the API is up and the GET was blocked.
	 * @param error the axios error
	 * @returns true if the request was rate limited
	 */
	private async __isRateLimited(error: any): Promise<boolean>
	{
		if (error?.response) { return error.response.status === 429; }
		if (error?.code !== "ERR_NETWORK") { return false; }

		if (!this.__rateLimitCheck)
		{
			this.__rateLimitCheck = axios.head(API_URL, { timeout: 5000, validateStatus: () => true })
				.then(() => true)
				.catch(() => false)
				.finally(() => { this.__rateLimitCheck = undefined; });
		}

		return this.__rateLimitCheck;
	}

	/**
	 * Creates a param
	 * @param node the node
	 * @param value the value
	 * @returns the param string
	 */
	private static __param(node: string, value?: string | number, append?: boolean): string
	{
		if (!node || value === undefined || value === "") { return ""; }
		return `${append ? "&" : "?"}${node}=${value}`;
	}
	//#endregion
}