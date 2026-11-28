import type { CapKey, ScopeKey } from "@piggy/door";
import { type DoorTool, opens } from "./tool.ts";
import {
  channelsMeasure,
  creatorsAdd,
  creatorsGet,
  creatorsList,
  creatorsMove,
  creatorsNote,
  creatorsUpdate,
  dealsPropose,
  dealsStatus,
  postsAdd,
  postsCheck,
  programGet,
} from "./tools/creators.ts";
import { outreachClassify, outreachSend, outreachThread, playbookRead } from "./tools/outreach.ts";
import { changesPropose, proposalsGet, proposalsList } from "./tools/propose.ts";
import {
  changesList,
  numbersRead,
  projectGet,
  projectsList,
  runsGet,
  runsList,
  toolsList,
} from "./tools/read.ts";
import { runsStart } from "./tools/research.ts";
import { tasksDone, tasksNext, tasksRelease } from "./tools/tasks.ts";
import { whoami } from "./tools/whoami.ts";

/**
 * The one list of door tools. The MCP server lists and calls them, and the
 * console's Agents page says what each scope opens, from here alone. A new
 * door tool is its definition and one line.
 */
export const doorTools: readonly DoorTool[] = [
  whoami,
  projectsList,
  projectGet,
  numbersRead,
  changesList,
  toolsList,
  runsGet,
  runsList,
  runsStart,
  changesPropose,
  proposalsGet,
  proposalsList,
  tasksNext,
  tasksDone,
  tasksRelease,
  programGet,
  creatorsList,
  creatorsGet,
  creatorsAdd,
  creatorsUpdate,
  creatorsNote,
  channelsMeasure,
  creatorsMove,
  dealsPropose,
  dealsStatus,
  postsAdd,
  postsCheck,
  playbookRead,
  outreachThread,
  outreachSend,
  outreachClassify,
];

const byName = new Map(doorTools.map((tool) => [tool.name, tool]));

export const getDoorTool = (name: string): DoorTool | undefined => byName.get(name);

/** The door tools an agent's scopes open: all it is ever shown. */
export const doorToolsFor = (scopes: readonly ScopeKey[]): DoorTool[] =>
  doorTools.filter((tool) => opens(scopes, tool));

/** The door tools whose calls count against a cap. */
export const doorToolsUnder = (cap: CapKey): DoorTool[] =>
  doorTools.filter((tool) => tool.cap === cap);
