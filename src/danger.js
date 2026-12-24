// État de danger commun à la jauge HUD et au système sonore d'alerte (zéro divergence son/écran)
export function computeDanger(sim) {
  const ISO_CAPTURE_SEC = 15;
  const iso = sim.isolatedTimer || 0;
  const pct = Math.max(0, Math.min(100, (iso / ISO_CAPTURE_SEC) * 100));
  const mNear = sim.nearMates !== undefined ? sim.nearMates : 8;
  const cNear = sim.nearCops !== undefined ? sim.nearCops : 0;
  const cdist = sim.crowdDist || 0;
  let mode = 'ok', label = 'Dans ta manif', val = 'Protégé';
  if (iso > 2.4 || (cNear >= 2 && mNear < 5 && iso > 0.5)) {
    mode = pct >= 55 ? 'crit' : 'danger';
    label = pct >= 55 ? '⚠ CAPTURE IMMINENTE' : (cNear >= 3 ? 'CRS t’encercle' : 'Pression CRS');
    val = `${Math.max(0, ISO_CAPTURE_SEC - iso).toFixed(1)} s`;
  } else if (iso > 0.5 || cdist > 12 || (sim.matesClose !== undefined && sim.matesClose < 3)) {
    mode = 'warn';
    label = '⚠ Éloigné du cortège';
    val = `${Math.round(cdist)} m`;
  } else if (iso > 0.35) {
    mode = 'recover';
    label = 'Pression en baisse';
    val = `${Math.round(pct)} %`;
  }
  return { mode, pct, label, val, iso };
}
