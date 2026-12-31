// Коротке посилання «Поділитися»: #s=1~<ключ><значення>~... Сервера немає, тож посилання саме несе піч, але лише те, чим вона
// відрізняється від опорної печі нижче. Ключ - номер рядка у двох знаках (основа 36). Старі посилання #config= читаються далі (persist.js).
import { getByPath, setByPath } from './config.js';

// УВАГА: надіслані посилання живуть роками. Рядки не переставляти, не вилучати й значень не міняти, навіть коли зміниться
// defaultConfig; нове поле конфігу дописувати В КІНЕЦЬ. Тест тримає контрольну суму перших 99 рядків.
export const LINK_FIELDS = [
  ['dimensions.widthCm', 70], ['dimensions.depthCm', 55], ['dimensions.heightCm', 95], ['dimensions.legHeightCm', 15],
  ['materials.steelThicknessMm', 5], ['materials.firebrickThicknessCm', 4], ['chimney.diameterCm', 17.5], ['chimney.heightCm', 130],
  ['chimney.outlet', 'top'], ['chimney.route', 'up'], ['chimney.connectorLengthCm', 30], ['chimney.totalHeightM', 5], ['chimney.bends', 0],
  ['baffle.type', 'plate'], ['baffle.heightCm', 52], ['baffle.angleDeg', -2], ['baffle.frontGapCm', 4], ['primaryAir.holeCount', 9],
  ['primaryAir.holeDiameterCm', 1.2], ['primaryAir.holeSpacingCm', 8], ['primaryAir.openPct', 52], ['secondaryAir.holeCount', 45],
  ['secondaryAir.holeDiameterCm', 0.5], ['secondaryAir.holeSpacingCm', 1.2], ['secondaryAir.channelWidthCm', 5], ['secondaryAir.channelDepthCm', 4],
  ['secondaryAir.preheatLengthCm', 52], ['secondaryAir.manifoldHeightCm', 4], ['secondaryAir.bottomIntake', true], ['airWash.gapCm', 1.4],
  ['airWash.intakePct', 60], ['airWash.slotWidthPct', 94], ['airWash.channelWidthCm', 4], ['airWash.channelDepthCm', 4],
  ['airWash.preheatLengthCm', 45], ['flow.visible', false], ['flow.animated', true], ['flow.aero', false], ['visibility.firebrick', true],
  ['visibility.baffle', true], ['visibility.airChannels', true], ['visibility.chimney', true], ['visibility.section', false],
  ['visibility.grid', true], ['visibility.thermal', false], ['visibility.shields', false], ['explode.enabled', false], ['explode.distanceCm', 18],
  ['operation.mode', 'medium'], ['operation.secondaryAirPct', 55], ['operation.flameIntensity', 0.62], ['thermal.insulationThicknessCm', 3],
  ['thermal.baffleRefractoryThicknessCm', 3], ['thermal.targetCombustionTempC', 850], ['thermal.heatExchangePasses', 2], ['testBurn.loadMode', 'auto'],
  ['testBurn.woodSpecies', 'birch'], ['testBurn.woodMoisturePct', 15], ['testBurn.loadKg', 8], ['testBurn.measuredBurnHours', 7.5],
  ['testBurn.measuredUsefulHeatKwh', 0], ['testBurn.flueTempC', 260], ['testBurn.stoveTopTempC', 420], ['testBurn.glassTempC', 180],
  ['testBurn.smokeOpacityPct', 5], ['viewMode', '3d'], ['door.type', 'strip'], ['door.widthCm', 42], ['door.heightCm', 38],
  ['door.preferredWidthCm', 42], ['door.preferredHeightCm', 38], ['door.frameThicknessCm', 3], ['door.glassInsetCm', 2], ['door.glass', true],
  ['door.openAngleDeg', 70], ['door.hingeSide', 'left'], ['door.isOpen', false], ['camera.fov', 50], ['camera.distance', 270], ['camera.targetY', 60],
  ['room.purpose', 'room'], ['room.inputMode', 'area'], ['room.volumeM3', 60], ['room.areaM2', 22], ['room.ceilingM', 2.7],
  ['colors.steel', '#3a3d43'], ['colors.steelRoughness', 0.34], ['colors.steelMetalness', 0.78], ['colors.brick', '#cdbf9e'],
  ['colors.glass', '#8ca7be'], ['colors.floor', '#1c1e22'], ['colors.flameCore', '#ffa04d'], ['colors.handle', '#d6d6d6'],
  ['combustion.washAsSecondary', true], ['combustion.tertiary.enabled', false], ['combustion.tertiary.holeCount', 8],
  ['combustion.tertiary.holeDiameterCm', 0.5], ['combustion.catalyst.enabled', false], ['combustion.catalyst.lightoffC', 260],
];

export function encodeLink(cfg) {
  const parts = LINK_FIELDS.flatMap(([path, base], i) => {
    const v = getByPath(cfg, path);
    if (v === undefined || v === base) return [];
    return [i.toString(36).padStart(2, '0') + (typeof v === 'boolean' ? +v : encodeURIComponent(String(v).replace(/^#/, '')))];
  });
  return ['1', ...parts].join('~');
}

// Текст після «#s=» -> повний об'єкт печі. Кидає на чужому чи обрізаному записі. Межі значень перевіряє sanitize.js.
export function decodeLink(text) {
  const [version, ...parts] = text.split('~');
  if (version !== '1') throw new Error('link version');
  const out = {};
  for (const [path, base] of LINK_FIELDS) setByPath(out, path, base);
  for (const part of parts) {
    const field = /^[0-9a-z]{2}./.test(part) && LINK_FIELDS[parseInt(part.slice(0, 2), 36)];
    if (!field) throw new Error('link field');
    const [path, base] = field, raw = decodeURIComponent(part.slice(2));
    const v = typeof base === 'boolean' ? raw === '1' : typeof base === 'number' ? Number(raw) : base.startsWith('#') ? `#${raw}` : raw;
    if (Number.isNaN(v)) throw new Error('link number');
    setByPath(out, path, v);
  }
  return out;
}
