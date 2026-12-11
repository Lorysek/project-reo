// Dialogue data from data/dialogues.json. An NPC with "dialogue": "<id>" in data/npcs.json talks with DIALOGUES[id]
// (ui/dialogueWindow.js). A new dialogue is a new entry there:
//   entry: [{ quest?, state?, node }, …]   the first rule that matches picks the opening node (quest in that state; a rule
//                                         without a quest always matches)
//   nodes: { id: { text, choices: [{ label, actions?: [action, …], next?: node id }] } }
//          a choice runs its actions, then shows `next`, or closes the window when it has none
// Actions: { type: 'acceptQuest', quest } · { type: 'turnInQuest', quest } · { type: 'close' }
import { DATA } from '../data/gameData.js';

export const DIALOGUES = DATA.json.dialogues;   // checked by data/load.js
