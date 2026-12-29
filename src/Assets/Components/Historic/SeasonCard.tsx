import { Box, Card, Typography } from "@mui/material";
import { ArrowheadTheme } from "../../Theme/ArrowheadTheme";
import { PlayedSeason } from "./PlayedSeason";

interface SeasonCardProps
{
	current: PlayedSeason;
	/** The season played before this one, used to show the change */
	previous?: PlayedSeason;
}

interface StatProps
{
	label: string;
	value: number;
	previous?: number;
	suffix?: string;
}

/** A statistic with its change since the previous season */
function Stat(props: StatProps)
{
	const { label, value, previous, suffix } = props;
	const format = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 2 });

	const change = previous === undefined ? 0 : Math.round((value - previous) * 100) / 100;

	return (
		<Box>
			<Typography variant="caption" component="div">{label}</Typography>
			<Typography variant="h6" component="div">{format(value)}{suffix}</Typography>
			{change !== 0 && <Typography variant="caption" component="div" sx={{ color: change > 0 ? ArrowheadTheme.halo_mint : ArrowheadTheme.halo_salmon }}>
				{change > 0 ? "\u25B2" : "\u25BC"} {format(Math.abs(change))}
			</Typography>}
		</Box>
	);
}

/** One season's statistics */
export function SeasonCard(props: SeasonCardProps)
{
	const { current, previous } = props;
	const { season, sr } = current;

	return (
		<Card sx={{ height: "100%", backgroundColor: ArrowheadTheme.card }}>
			<Box sx={{ 
				display: "flex", alignItems: "center", p: 2, minHeight: "96px", backgroundSize: "cover", backgroundPosition: "0 10%",
				backgroundImage: `linear-gradient(90deg, ${ArrowheadTheme.background}F2, ${ArrowheadTheme.background}80), url("${season.image_urls.card_background}")` }}>
				<Box>
					<Typography variant="h5" component="div">{season.season_name}</Typography>
					{season.name && season.name !== season.season_name && <Typography variant="body2">{season.name}</Typography>}
				</Box>
			</Box>
			<Box sx={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 2, p: 2 }}>
				<Stat label="KDA" value={sr.kda} previous={previous?.sr.kda} />
				<Stat label="Win Rate" value={sr.winRate} previous={previous?.sr.winRate} suffix="%" />
				<Stat label="Accuracy" value={sr.shots.accuracy} previous={previous?.sr.shots.accuracy} suffix="%" />
				<Stat label="Matches" value={sr.matchesPlayed} />
				<Stat label="Wins" value={sr.breakdowns.matches.wins} />
				<Stat label="KDR" value={sr.kdr} />
				<Stat label="Kills" value={sr.summary.kills} />
				<Stat label="Deaths" value={sr.summary.deaths} />
				<Stat label="Assists" value={sr.summary.assists} />
			</Box>
		</Card>
	);
}
