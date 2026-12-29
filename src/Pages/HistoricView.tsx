import { Box, Divider, Grid, Toolbar, Typography } from "@mui/material";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Helmet } from "react-helmet";
import { useParams } from "react-router-dom";

import { ViewProps } from "./Props/ViewProps";
import { ServiceRecord } from "../Objects/Model/ServiceRecord";
import { SRTabs } from "../Assets/Components/Layout/AHDrawer";
import { SeasonsChart } from "../Assets/Components/Charts/SeasonsChart";
import { PlayedSeason } from "../Assets/Components/Historic/PlayedSeason";
import { SeasonBests } from "../Assets/Components/Historic/SeasonBests";
import { SeasonCard } from "../Assets/Components/Historic/SeasonCard";
import { SeasonTotals } from "../Assets/Components/Historic/SeasonTotals";
import { Debugger } from "../Objects/Helpers/Debugger";
import { HaloDotAPISeason } from "../Database/Schemas/AutocodeMetadata";
import { UhOh } from "./UhOh";

export function HistoricView(props: ViewProps)
{
	//#region Props and Navigate
	const { app, setLoadingMessage, setBackgroundLoadingProgress, updatePlayer, switchTab, setApiError } = props;
	const { gamertag } = useParams();
	//#endregion

	//#region State
	const [error, setError] = useState("");
	const [seasons, setSeasons] = useState<HaloDotAPISeason[]>([]);
	const [historicStats, setHistoricStats] = useState<ServiceRecord[]>([]);
	const [missingSeasons, setMissingSeasons] = useState<string[]>([]);
	const [isFinished, setIsFinished] = useState(false);
	//#endregion

	/** The seasons with at least one match, oldest first */
	const played = useMemo(() =>
	{
		const result: PlayedSeason[] = [];
		seasons.forEach((season, index) =>
		{
			const sr = historicStats[index];
			if (sr && sr.matchesPlayed > 0) { result.push({ season, sr }); }
		});
		return result;
	}, [seasons, historicStats]);

	/** The seasons that loaded, but have no matches */
	const unplayed = seasons.map(s => s.season_name).filter(name => !missingSeasons.includes(name) && !played.some(p => p.season.season_name === name));

	/**
	 * Loads the season history, only asking the API for seasons that are not already in Firebase
	 * @param isCancelled returns true once the user has left this page or switched gamertags
	 */
	const loadData = useCallback(async (isCancelled: () => boolean) =>
	{
		Debugger.LoadView("HistoricView");

		// Gamertag is required
		if (!gamertag) { switchTab("/", SRTabs.Search); return; }

		// Reset the view
		switchTab(undefined, SRTabs.SeasonHistory);
		setError("");
		setHistoricStats([]);
		setMissingSeasons([]);
		setIsFinished(false);
		setLoadingMessage("Loading season history for " + gamertag);

		// Check if gamertag is allowed to be loaded
		const isPrivate = await app.IsGamertagPrivate(gamertag);
		if (isCancelled()) { return; }
		if (isPrivate)
		{
			setError(`${gamertag} is private and cannot be loaded.`);
			setLoadingMessage("");
			return;
		}

		// Get what we have in Firebase
		const [allSeasons, player] = await Promise.all([
			app.GetSeasons(),
			app.GetPlayerFromFirebase(gamertag, undefined, true)
		]);
		if (isCancelled()) { return; }

		setSeasons(allSeasons);
		updatePlayer(player.gamertag, player.appearance, player.serviceRecord, player.csrs, player.careerRank);

		// Match by season identifier, Firebase does not return the seasons in chronological order
		const loaded = new Map<string, ServiceRecord>();
		for (const sr of player.historicStats ?? []) { if (sr.season) { loaded.set(sr.season, sr); } }

		// Seasons that we don't have show as empty so the chart stays lined up with its labels
		const showLoaded = () => setHistoricStats(allSeasons.map(s => loaded.get(s.properties.identifier) ?? new ServiceRecord(undefined, s.properties.identifier)));
		if (loaded.size > 0) { showLoaded(); }

		// The current season is never marked as cached, so it is always refreshed
		const uncached = await app.GetUncachedHistoricSeasons(player.gamertag, allSeasons);
		const canUpdate = await app.CanUpdate();
		if (isCancelled()) { return; }
		setLoadingMessage("");

		if (canUpdate)
		{
			for (let i = 0; i < uncached.length; i++)
			{
				setBackgroundLoadingProgress(`Loading season ${i + 1} of ${uncached.length}`);

				const sr = await app.GetServiceRecordData(player.gamertag, uncached[i]);
				if (sr?.data)
				{
					await app.SetPreviousSeasonStats(player.gamertag, uncached[i], sr);
					loaded.set(uncached[i], new ServiceRecord(sr, uncached[i]));
				}

				// Stop asking for seasons if nobody is waiting for them
				if (isCancelled()) { return; }
			}
		}
		else { setApiError(true); }

		// Update state
		if (loaded.size > 0) { showLoaded(); }
		else { setError("Cannot load data, try again later."); }
		setMissingSeasons(allSeasons.filter(s => !loaded.has(s.properties.identifier)).map(s => s.season_name));
		setIsFinished(true);
		setBackgroundLoadingProgress("");

		// Log event
		app.logger.LogViewHistoric();

	}, [app, gamertag, switchTab, updatePlayer, setLoadingMessage, setBackgroundLoadingProgress, setApiError]);

	useEffect(() =>
	{
		let cancelled = false;
		loadData(() => cancelled);
		return () => { cancelled = true; };
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [gamertag]);

	if (error) { return <UhOh ignoreHelmet primaryMessage={`Couldn't load ${gamertag}`} secondaryMessage={error} switchTab={switchTab} /> }
	return (
		<Box component="main" className="pageContainer">
			<Helmet>
				<title>{`Spartan Record | Season History | ${gamertag}`}</title>
				<meta name="description" content={`Halo Infinite season history for ${gamertag}`} />
				<meta property="og:title" content="Spartan Record" />
				<meta property="og:image" content="https://spartanrecord.com/images/banner.png" />
				<link rel="canonical" href={`https://spartanrecord.com/service_record/historic/${gamertag}`} />
			</Helmet>
			<Toolbar />
			<Divider />
			<Box className="underToolbarContainer">
				<Grid container spacing={2}>
					{played.length > 0 && <Grid item xs={12} lg={played.length > 1 ? 6 : 12}>
						<SeasonTotals played={played} />
					</Grid>}
					{played.length > 1 && <Grid item xs={12} lg={6}>
						<SeasonBests played={played} />
					</Grid>}
					{historicStats.length > 0 && <Grid item xs={12}>
						<SeasonsChart seasons={seasons} historicServiceRecords={historicStats} />
					</Grid>}
					{missingSeasons.length > 0 && <Grid item xs={12}>
						<Typography variant="body2" sx={{ textAlign: "center" }}>{`Couldn't load: ${missingSeasons.join(", ")}. These show as 0, try again later.`}</Typography>
					</Grid>}
					{/* Newest season first */}
					{played.map((current, index) => (
						<Grid item xs={12} md={6} xl={4} key={current.season.properties.identifier}>
							<SeasonCard current={current} previous={played[index - 1]} />
						</Grid>
					)).reverse()}
					{isFinished && unplayed.length > 0 && <Grid item xs={12}>
						<Typography variant="body2" sx={{ textAlign: "center" }}>{`No matches played in: ${unplayed.join(", ")}`}</Typography>
					</Grid>}
				</Grid>
			</Box>
		</Box>
	);
}
