// A tiny event emitter, so game logic can announce what happened (a hit, a death) without knowing about effects or UI.
export function createEmitter() {
  const handlers = {};
  return {
    on(type, fn) { (handlers[type] ||= []).push(fn); return () => { handlers[type] = handlers[type].filter(f => f !== fn); }; },
    emit(type, data) { for (const fn of handlers[type] || []) fn(data); },
  };
}

// Combat events: 'swing' { attacker, angle } at the start of the strike (the hit is decided right after), 'hit' { attacker, target, damage, weapon },
// 'miss' { attacker, target, reason: 'miss' (the hit roll) | 'air' (a free swing with nobody in the arc) }, 'death' { entity, killer }, 'respawn' { entity }.
export const combatEvents = createEmitter();
