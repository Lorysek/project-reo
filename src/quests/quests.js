// Quest data. A new quest is a new entry here (and, for its giver, a dialogue in quests/dialogues.js); the logic lives in
// quests/questSystem.js. Each quest:
//   { title, giver (NPC id from CONFIG.npcs), location, description,
//     objectives: [{ type: 'kill', enemyType, count, label }],   ('kill': kills of that enemy type by the hero while active)
//     reward: { items: [[item id, count], …] },                   (added to the pack even when it makes the hero overweight)
//     steps: { active, readyToTurnIn },                            (the current step shown in the journal)
//     readyMessage,                                                (the one message shown when every objective is done)
//     requires? [quest ids that must be completed first] }
// States (gameState.quests[id].state; no record = 'available' once its requirements are met):
//   available → active (accepted) → readyToTurnIn (every objective done) → completed (turned in, reward given).
export const QUESTS = {
  bandits_radim: {
    title: 'Bandité u Radimi',
    giver: 'elder-vlastimil',
    location: 'Radim',
    description: 'Stařešina Vlastimil prosí o pomoc: ves sužují bandité, kteří se usadili na okraji lesa východně od Radimi. ' +
      'Za zabití čtyř z nich slíbil deset klobás.',
    objectives: [{ type: 'kill', enemyType: 'bandit', count: 4, label: 'Zabití bandité' }],
    reward: { items: [['klobasa', 10]] },
    steps: { active: 'Zabij 4 bandity v lese u Radimi', readyToTurnIn: 'Vrať se za Stařešinou Vlastimilem' },
    readyMessage: 'Úkol splněn – vrať se za Stařešinou Vlastimilem',
  },
};

export const QUEST_STATES = ['available', 'active', 'readyToTurnIn', 'completed'];
