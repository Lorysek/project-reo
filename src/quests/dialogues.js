// Dialogue data. An NPC with `dialogue: '<id>'` in CONFIG.npcs talks with DIALOGUES[id] (ui/dialogueWindow.js).
// A new dialogue is a new entry here:
//   entry: [{ quest?, state?, node }, …]   the first rule that matches picks the opening node (quest in that state; a rule
//                                         without a quest always matches)
//   nodes: { id: { text, choices: [{ label, actions?: [action, …], next?: node id }] } }
//          a choice runs its actions, then shows `next`, or closes the window when it has none
// Actions: { type: 'acceptQuest', quest } · { type: 'turnInQuest', quest } · { type: 'close' }
export const DIALOGUES = {
  elder: {
    entry: [
      { quest: 'bandits_radim', state: 'readyToTurnIn', node: 'turnIn' },
      { quest: 'bandits_radim', state: 'active', node: 'progress' },
      { quest: 'bandits_radim', state: 'available', node: 'offer' },
      { node: 'thanks' },
    ],
    nodes: {
      offer: {
        text: 'Zdravím poutníku, naši ves sužují bandité, zabij 4 a dostaneš ode mě 10 klobás. Pomůžeš nám?',
        choices: [
          { label: 'ANO', actions: [{ type: 'acceptQuest', quest: 'bandits_radim' }] },
          { label: 'NE' },
        ],
      },
      progress: {
        text: 'Ještě jsi nezabil dost banditů, poutníku. Les je jich plný.',
        choices: [{ label: 'Rozumím' }],
      },
      turnIn: {
        text: 'Děkuji ti, poutníku. Ves ti je zavázána. Tady máš, co jsem slíbil.',
        choices: [{ label: 'Převzít odměnu', actions: [{ type: 'turnInQuest', quest: 'bandits_radim' }] }],
      },
      thanks: {
        text: 'Buď zdráv, poutníku. Dokud budu živ, v Radimi pro tebe vždy najdeme místo u ohně.',
        choices: [{ label: 'Sbohem' }],
      },
    },
  },
};
