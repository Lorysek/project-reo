// Quest data from data/quests.json. A new quest is a new entry there (and, for its giver, a dialogue in data/dialogues.json);
// the logic lives in quests/questSystem.js. Each quest:
//   { title, giver (NPC id from data/npcs.json), location, description,
//     objectives: [{ type: 'kill', enemyType, count, label }],   ('kill': kills of that enemy kind (enemies.csv kind) by the hero while active)
//     reward: { items: [[item id, count], …] },                   (added to the pack even when it makes the hero overweight)
//     steps: { active, readyToTurnIn },                            (the current step shown in the journal)
//     readyMessage,                                                (the one message shown when every objective is done)
//     requires? [quest ids that must be completed first] }
// States (gameState.quests[id].state; no record = 'available' once its requirements are met):
//   available → active (accepted) → readyToTurnIn (every objective done) → completed (turned in, reward given).
import { DATA } from '../data/gameData.js';
export const QUESTS = DATA.json.quests;   // data/quests.json (checked by data/load.js)

export const QUEST_STATES = ['available', 'active', 'readyToTurnIn', 'completed'];
