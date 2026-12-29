import { HaloDotAPISeason } from "../../../Database/Schemas/AutocodeMetadata";
import { ServiceRecord } from "../../../Objects/Model/ServiceRecord";

/** A season that the player has at least one match in */
export interface PlayedSeason
{
	season: HaloDotAPISeason;
	sr: ServiceRecord;
}
