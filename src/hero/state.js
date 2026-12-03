// Hero state (position, path, attack timers, hit count).

/* =====================================================================
   HERO (with an x-ray silhouette so hills, rocks and trees never hide him)
   ===================================================================== */
export const hero = { x: 0, z: 0, rot: 0, targetRot: 0, path: [], speed: 0, attackT: -1, cooldown: 0, hitDone: false, phase: 0, hits: 0 };
