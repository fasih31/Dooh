import { manifestFor } from "../../../governance/service";
import { governanceStore } from "../../../governance/store";

/** Whether the screen's playlist holds an ad right now. */
export const approvalPlaysHere = async (screenId: string) => (await manifestFor((await governanceStore().getScreen(screenId))!)).items.length > 0;
