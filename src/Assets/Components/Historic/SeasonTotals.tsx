import { Box } from "@mui/material";
import { BreakdownTile } from "../Breakdowns/BreakdownTile";
import { TitleCard } from "../Cards/TitleCard";
import { PlayedSeason } from "./PlayedSeason";

/** Combined statistics for every season */
export function SeasonTotals(props: { played: PlayedSeason[] })
{
	const { played } = props;

	const sum = (get: (p: PlayedSeason) => number) => played.reduce((total, p) => total + get(p), 0);
	const matches = sum(p => p.sr.matchesPlayed);
	const wins = sum(p => p.sr.breakdowns.matches.wins);
	const kills = sum(p => p.sr.summary.kills);
	const deaths = sum(p => p.sr.summary.deaths);
	const assists = sum(p => p.sr.summary.assists);

	if (matches === 0) { return <></>; }
	return (
		<TitleCard title="All Seasons">
			<Box sx={{ display: "flex", flexDirection: "row", flexWrap: "wrap", alignItems: "center", justifyContent: "space-evenly", width: "100%" }}>
				<BreakdownTile title="Seasons Played" value={played.length} isMainStat />
				<BreakdownTile title="Matches" value={matches} isMainStat />
				<BreakdownTile title="Win Rate" value={wins / matches * 100} isMainStat isPercent />
				<BreakdownTile title="KDA" value={(kills + assists / 3 - deaths) / matches} isMainStat />
				<BreakdownTile title="KDR" value={deaths === 0 ? kills : kills / deaths} isMainStat />
				<BreakdownTile title="Kills" value={kills} isMainStat />
			</Box>
		</TitleCard>
	);
}
