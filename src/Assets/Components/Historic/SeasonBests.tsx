import { Box, Typography } from "@mui/material";
import { ArrowheadTheme } from "../../Theme/ArrowheadTheme";
import { TitleCard } from "../Cards/TitleCard";
import { PlayedSeason } from "./PlayedSeason";

/** Seasons with fewer matches than this don't count towards averages, one great match isn't a best season */
const MIN_MATCHES = 10;

interface Best
{
	title: string;
	value: (p: PlayedSeason) => number;
	suffix?: string;
	/** Is this an average? If so, needs a minimum number of matches */
	isAverage?: boolean;
}

const BESTS: Best[] = [
	{ title: "Best KDA", value: p => p.sr.kda, isAverage: true },
	{ title: "Best Win Rate", value: p => p.sr.winRate, suffix: "%", isAverage: true },
	{ title: "Best Accuracy", value: p => p.sr.shots.accuracy, suffix: "%", isAverage: true },
	{ title: "Most Kills / Game", value: p => p.sr.summary.kills / p.sr.matchesPlayed, isAverage: true },
	{ title: "Most Matches", value: p => p.sr.matchesPlayed },
	{ title: "Most Kills", value: p => p.sr.summary.kills },
];

/** The player's best season for each statistic */
export function SeasonBests(props: { played: PlayedSeason[] })
{
	const { played } = props;

	// A best season needs something to be compared to
	if (played.length < 2) { return <></>; }

	const bests = BESTS.map(best =>
	{
		const eligible = best.isAverage ? played.filter(p => p.sr.matchesPlayed >= MIN_MATCHES) : played;
		if (eligible.length === 0) { return undefined; }

		const winner = eligible.reduce((top, p) => best.value(p) > best.value(top) ? p : top);
		return { ...best, season: winner.season.season_name, result: best.value(winner) };
	});

	return (
		<TitleCard title="Personal Bests">
			<Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr 1fr", md: "repeat(3, 1fr)" }, gap: 1, width: "95%", mt: 1, mb: 2 }}>
				{bests.map(best => best && <Box key={best.title} sx={{ backgroundColor: ArrowheadTheme.box, borderRadius: 2, p: 1.5, textAlign: "center" }}>
					<Typography variant="caption" component="div">{best.title}</Typography>
					<Typography variant="h5" component="div">{best.result.toLocaleString(undefined, { maximumFractionDigits: 2 })}{best.suffix}</Typography>
					<Typography variant="subtitle1" component="div" sx={{ color: ArrowheadTheme.label }}>{best.season}</Typography>
				</Box>)}
			</Box>
		</TitleCard>
	);
}
