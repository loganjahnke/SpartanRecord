import { Box, Divider, Toolbar } from "@mui/material";
import { useCallback, useEffect, useState } from "react";
import { Helmet } from "react-helmet";
import { useParams } from "react-router-dom";

import { ViewProps } from "./Props/ViewProps";
import { Cookie } from "../Objects/Helpers/Cookie";
import { SRTabs } from "../Assets/Components/Layout/AHDrawer";
import { ServiceRecordGrid } from "../Assets/Components/ServiceRecord/ServiceRecordGrid";
import { SR } from "../Objects/Helpers/Statics/SR";
import { Player } from "../Objects/Model/Player";
import { Debugger } from "../Objects/Helpers/Debugger";
import { HaloDotAPISeason } from "../Database/Schemas/AutocodeMetadata";
import { UhOh } from "./UhOh";

export function PlayerView(props: ViewProps)
{
	//#region Props and Navigate
	const { app, player, isSubscribedToPatreon, setLoadingMessage, setBackgroundLoadingProgress, updatePlayer, switchTab, setApiError } = props;
	const { gamertag } = useParams();
	//#endregion
	
	//#region State
	const [error, setError] = useState<string>("");
	const [showPerMatch, setShowPerMatch] = useState(false);
	const [season, setSeason] = useState("");
	const [seasons, setSeasons] = useState<HaloDotAPISeason[]>([]);
	//#endregion

	/**
	 * Clears the loading messages
	 */
	const clearLoadingMessages = useCallback(() =>
	{
		setLoadingMessage("");
		setBackgroundLoadingProgress("");
	}, [setLoadingMessage, setBackgroundLoadingProgress]);

	/**
	 * Loads the player from firebase
	 * @returns the player object
	 */
	const loadFromFirebase = useCallback(async () =>
	{
		if (!gamertag) { return new Player(); }

		// Set page gamertag and show loading message
		setLoadingMessage("Loading " + gamertag);
				
		// Get the player from firebase and show on screen
		const player = await app.GetPlayerFromFirebase(gamertag, season);

		// Update state
		updatePlayer(player.gamertag, player.appearance, player.serviceRecord, player.csrs, player.careerRank);

		return player;

	}, [gamertag, app, season, setLoadingMessage, updatePlayer]);

	/**
	 * Loads the player from GruntAPI
	 * @param currSR the current service record from Firebase
	 */
	const loadFromGruntDotAPI = useCallback(async (firebasePlayer: Player) =>
	{
		// If we are already syncing this gamertag, quit early
		if (!gamertag || app.IsSyncing(gamertag)) 
		{ 
			clearLoadingMessages(); 
			return; 
		}

		// Ensure we can update from GruntAPI
		if (!await app.CanUpdate())
		{
			setApiError(true);

			if (firebasePlayer.serviceRecord.IsEmpty())
			{
				setError("Cannot load data, try again later.");
			}

			return false;
		}

		// Show background loading message
		setLoadingMessage("");
		setBackgroundLoadingProgress(SR.DefaultLoading);

		// Otherwise get latest data from GruntAPI
		app.AddToSyncing(gamertag);

		// Get updated player
		const gruntAPIPlayer = Player.Copy(firebasePlayer);
		await app.UpdatePlayerFromGruntAPI(gruntAPIPlayer, season);
		if (!gruntAPIPlayer) 
		{
			clearLoadingMessages();
			app.RemoveFromSyncing(gamertag);

			if (firebasePlayer.serviceRecord.IsEmpty())
			{
				setError("Cannot load data, try again later.");
			}

			return false;
		}

		// Error checking
		if (firebasePlayer.serviceRecord.IsEmpty() && gruntAPIPlayer.serviceRecord.IsEmpty())
		{
			clearLoadingMessages();
			app.RemoveFromSyncing(gamertag);
			setError("Cannot load data, try again later.");
			return false;
		}

		// Update state
		updatePlayer(gruntAPIPlayer.gamertag, gruntAPIPlayer.appearance, gruntAPIPlayer.serviceRecord, gruntAPIPlayer.csrs, gruntAPIPlayer.careerRank, gruntAPIPlayer.isPrivate, firebasePlayer);

		// Store into Firebase
		await app.SetPlayerIntoFirebase(gruntAPIPlayer, season, firebasePlayer.serviceRecord);

		// Check if GruntAPI automatically corrected the gamertag
		// Make sure we point Firebase to the right gamertag
		if (gruntAPIPlayer.gamertag !== gamertag)
		{
			await app.UpdateGamertagReference(gruntAPIPlayer.gamertag, gamertag);
		}

		// Remove from syncing tracker
		app.RemoveFromSyncing(gamertag);

		// Add to recent players cookie
		if (gruntAPIPlayer.serviceRecordData && !(gruntAPIPlayer.serviceRecordData as any).error) { Cookie.addRecent(gruntAPIPlayer.gamertag); }

		return gruntAPIPlayer.serviceRecordData && !(gruntAPIPlayer.serviceRecordData as any).error && gruntAPIPlayer.serviceRecord.matchesPlayed !== firebasePlayer?.serviceRecord?.matchesPlayed;

	}, [gamertag, app, season, setLoadingMessage, setApiError, updatePlayer, setBackgroundLoadingProgress, clearLoadingMessages]);

	/**
	 * Loads the data for the view
	 */
	const loadData = useCallback(async () => 
	{		
		Debugger.LoadView("PlayerView");

		// Gamertag is required
		if (!gamertag) { switchTab("/", SRTabs.Search); return; }

		// Update tab
		switchTab(undefined, SRTabs.ServiceRecord);
		setError("");

		// Load available seasons
		if (!seasons || seasons.length === 0) 
		{ 
			const allSeasons = await app.GetSeasons();
			setSeasons(allSeasons);
		}

		// Check if gamertag is allowed to be loaded
		if (await app.IsGamertagPrivate(gamertag))
		{
			setError(`${gamertag} is private and cannot be loaded.`);
			clearLoadingMessages();
			return;
		}

		// Get from firebase
		const firebasePlayer = await loadFromFirebase();

		// Load from GruntAPI
		await loadFromGruntDotAPI(firebasePlayer);

		// Clear loading messages
		clearLoadingMessages();

		// Log event
		app.logger.LogViewServiceRecord();

	}, [app, gamertag, seasons, switchTab, loadFromFirebase, loadFromGruntDotAPI, clearLoadingMessages]);
	
	useEffect(() =>
	{
		loadData();
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [gamertag, season]);

	if (error) { return <UhOh ignoreHelmet primaryMessage={`Couldn't load ${gamertag}`} secondaryMessage={error} switchTab={switchTab} /> }
	return (
		<Box component="main" className="pageContainer">
			<Helmet>
				<title>{"Spartan Record | " + gamertag}</title>
				<meta name="description" content={`Halo Infinite service record for ${gamertag}`} />
				<meta property="og:title" content="Spartan Record" />
            	<meta property="og:image" content="https://spartanrecord.com/images/banner.png" />
				<link rel="canonical" href={`https://spartanrecord.com/service_record/${gamertag}`} />
			</Helmet>
			<Toolbar />
			<Divider />
			<Box className="underToolbarContainer" sx={{ overflow: "auto" }}>
				{player && <ServiceRecordGrid 
					app={app}
					gamertag={player.gamertag}
					serviceRecord={player.serviceRecord}
					careerRank={player.careerRank}
					isSubscribedToPatreon={isSubscribedToPatreon}
					season={season}
					seasons={seasons}
					setSeason={setSeason}
					csrs={player.csrs}
					showPerMatch={showPerMatch}
					setShowPerMatch={setShowPerMatch}
				/>}
			</Box>
		</Box>
	);
}