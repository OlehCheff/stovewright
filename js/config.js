// woodstove2 — централізований конфіг, міграція, валідація
import { shellLipCm, shellWeldA } from './production.js';
import {
  isFrameBaffle, isTubeDoor, BAFFLE_FRAME, FRAME_CHECKED_CM, FRAME_CHECKED_DOOR_CM, FRAME_CHECKED_BAFFLE, FRAME_CHECKED_STEEL_MM, FRAME_CHECKED_BRICK_CM, FRAME_CHECKED_TOL, TUBE_DOOR, hearthTopCm, baffleEffectiveHeightCm, frameFireboxLiters,
  frameHoleRow, sizeFrameHoles, baffleFrameLayout, frameLiningLayout, frameBaffleDesign, frameRearRise, tubeDoorAirSlots, tubeDoorMaxCm,
} from './frame-geometry.js';
// Нова конструкція (порожнистий бафль, дверцята з труби): решта файлів бере її геометрію звідси, як і всю іншу.
export {
  isFrameBaffle, isTubeDoor, BAFFLE_FRAME, FRAME_CHECKED_CM, TUBE_DOOR, hearthTopCm, baffleEffectiveHeightCm, frameFireboxLiters,
  frameHoleRow, sizeFrameHoles, baffleFrameLayout, frameLiningLayout, frameBaffleDesign, tubeDoorAirSlots, tubeDoorMaxCm,
};
export const STORAGE_KEY = 'woodstove2ConfigV1';
export const LEGACY_KEYS = ['woodstove1ConfigV2', 'woodstove1Config'];

// fillFactor — частка МАКСИМАЛЬНОЇ закладки (liters·0.12·0.9), яку рекомендує режим.
// ОЦІНКА, а не вимір: за наміром (неспадний патерн) — start-up це розпалювання
// (≈0.3 від максимальної), low/medium/high — звичайна закладка ≈0.65, overnight —
// повніша (0.70: на ніч топку набивають щільніше, ніж на день). Значення підібрані
// так, щоб час горіння ПОВНОЇ закладки (burn = energy/power, без множників режиму,
// потужність — з положень слайдерів режиму через fuelBedAir, physics-model.js)
// вкладався в типові межі: start-up 0.7–1.2 год, high 1.5–2.5, medium 3–4.5,
// low 5–7, overnight 8–12 (на плато тяги burn ≈ 2.6·fillFactor/fuelBedAir). Смуги —
// для здорової тяги: на слабкій (мала піч або повільний режим на холодній трубі,
// охолодження труби ∝ 1/витрата газу) потужність нижча, а горіння довше — REPORT §7.
// Раніше overnight (0.60) був МЕНШИМ за medium — артефакт подвійного кодування
// суворості режиму (слайдери + powerFactor), тепер його нема; див. REPORT §7.
export const OPERATION_PRESETS = {
  'start-up':  { primaryAirOpenPct: 95, secondaryAirPct: 85, airWashGapCm: 2.4, airWashIntakePct: 85, flameIntensity: 1.0,  flameColor: 0xffb347, fillFactor: 0.30 },
  'low':       { primaryAirOpenPct: 28, secondaryAirPct: 35, airWashGapCm: 1.2, airWashIntakePct: 55, flameIntensity: 0.35, flameColor: 0xff8844, fillFactor: 0.65 },
  'medium':    { primaryAirOpenPct: 52, secondaryAirPct: 55, airWashGapCm: 1.4, airWashIntakePct: 60, flameIntensity: 0.62, flameColor: 0xffa04d, fillFactor: 0.65 },
  'high':      { primaryAirOpenPct: 82, secondaryAirPct: 78, airWashGapCm: 2.0, airWashIntakePct: 80, flameIntensity: 0.88, flameColor: 0xffc261, fillFactor: 0.65 },
  'overnight': { primaryAirOpenPct: 15, secondaryAirPct: 24, airWashGapCm: 0.8, airWashIntakePct: 30, flameIntensity: 0.22, flameColor: 0xff6a33, fillFactor: 0.70 },
};

// Серія WS-1…WS-10 — градація готових моделей за ПОТУЖНІСТЮ в режимі medium
// (після designInternals), а не за «розміром на око», як у старих
// compact/standard/wide/workshop. Ціль серії — геометрична драбина ≈1.35× від WS-6
// (рішення власника: +30…40 % на модель; тест тримає кожен крок у 1.25–1.45×):
// 1.24 / 1.67 / 2.24 / 3.05 / 4.06 / 5.52 / 7.51 / 10.0 / 13.6 / 18.4 кВт.
// WS-6 навмисно дорівнює defaultConfig (габарити/матеріали/дверцята нижче — ті самі
// числа, що й у defaultConfig): це те, чим раніше був пресет 'standard'; його 5.52 кВт
// лишились незмінними крізь усі кроки фізики v5 (POWER_KW_PER_L переякорено саме під них).
// nominalKw — потужність medium ТАК, ЯК ЇЇ ПОКАЗУЄ UI після «Застосувати»
// (applyModelPreset + applyModePreset + designInternals), бо саме цю цифру
// називає підпис пресета; тест 66 тримає її в ±2 %. Сам patch (без
// designInternals) дає на −1.5…+0.8 % інше число (λ залежить від площі
// secondary-отворів, а designInternals перераховує їх за об'ємом топки): його
// тест тримає в ±5 %.
// Як підібрано габарити (перепін після кроків «повітря ложа», охолодження труби й
// тайбрейка бафля): потужність medium ∝ об'єму топки (physics-model.js:
// POWER_KW_PER_L · fuelBedAir, без обрізання за розміром; ≈0.056 кВт/л), тож цільові
// об'єми топки — 21.8 / 29.3 / 39.5 / 53.8 / 71.9 / 97.9 / 133.5 / 178.5 / 243.6 / 328.7 л.
// Для кожної моделі (крім WS-6) ширина × глибина × висота взяті з тих, що дають цей
// об'єм і лежать найближче до плавної кривої «габарит від об'єму» старої серії, з
// найменшими другими різницями вздовж серії; матеріали й ніжки — як були, дверцята
// зберігають колишню частку фасаду. Додаткові умови відбору: задній комір влазить,
// у medium немає SECONDARY_COLD, дверцята ≥ 22×22 см. Малі моделі (WS-1…WS-5) мають
// відносно WS-6 більші габарити, ніж дало б чисте масштабування, бо стінки (сталь +
// шамот + ізоляція ≈ 6 см з кожного боку) не масштабуються.
// Нижню межу серії (WS-1) задають ПРАКТИЧНІ межі, а не ККД (він від розміру
// печі майже не залежить, ~76-77 % на medium для будь-якого кроку серії):
// поліно 25 см має влізти в топку (внутрішні 34×31 см), дверцята ≥ 20×20 см,
// зона горіння під бафлем ≥ 15 см, «чесна» (без колишньої штучної підлоги
// 1.5 кВт) потужність ≥ ~1 кВт. WS-1 ≈1.2 кВт уже біля цієї межі: нижчий корпус не
// лишає місця під задній комір і дає SECONDARY_COLD (короткий підігрів secondary).
// Верх серії (WS-10) — 18.4 кВт при топці 329 л, майже та сама межа, що й була (18.7).
// Бафль/димохід у кожному patch — готовий результат designInternals для цієї
// геометрії (як і в старих пресетах), щоб applyModelPreset САМ ПО СОБІ (без
// наступного виклику designInternals) давав валідну піч. Усі ці габарити й
// nominalKw — ОЦІНКА моделі (власник не надавав виміряної потужності пресетів).
export const MODEL_PRESETS = {
  ws1: {
    labelKey: 'presetWs1', nominalKw: 1.24,
    patch: {
      dimensions: { widthCm: 46, depthCm: 43, heightCm: 47, legHeightCm: 18 },
      materials: { steelThicknessMm: 3, firebrickThicknessCm: 2.5 },
      chimney: { diameterCm: 14.5, heightCm: 105 },
      door: { widthCm: 22, heightCm: 22 },
      baffle: { heightCm: 26, angleDeg: 2, frontGapCm: 4 },
      operation: { mode: 'medium' },
    },
  },
  ws2: {
    labelKey: 'presetWs2', nominalKw: 1.67,
    patch: {
      dimensions: { widthCm: 49, depthCm: 44, heightCm: 55, legHeightCm: 17 },
      materials: { steelThicknessMm: 3, firebrickThicknessCm: 2.5 },
      chimney: { diameterCm: 15, heightCm: 110 },
      door: { widthCm: 24, heightCm: 24 },
      baffle: { heightCm: 30, angleDeg: -2, frontGapCm: 4 },
      operation: { mode: 'medium' },
    },
  },
  ws3: {
    labelKey: 'presetWs3', nominalKw: 2.24,
    patch: {
      dimensions: { widthCm: 53, depthCm: 46, heightCm: 65, legHeightCm: 17 },
      materials: { steelThicknessMm: 4, firebrickThicknessCm: 3 },
      chimney: { diameterCm: 15, heightCm: 115 },
      door: { widthCm: 28, heightCm: 28 },
      baffle: { heightCm: 36, angleDeg: -2, frontGapCm: 4 },
      operation: { mode: 'medium' },
    },
  },
  ws4: {
    labelKey: 'presetWs4', nominalKw: 3.05,
    patch: {
      dimensions: { widthCm: 57, depthCm: 48, heightCm: 75, legHeightCm: 16 },
      materials: { steelThicknessMm: 4, firebrickThicknessCm: 3 },
      chimney: { diameterCm: 16, heightCm: 120 },
      door: { widthCm: 32, heightCm: 30 },
      baffle: { heightCm: 41, angleDeg: -2, frontGapCm: 4 },
      operation: { mode: 'medium' },
    },
  },
  ws5: {
    labelKey: 'presetWs5', nominalKw: 4.06,
    patch: {
      dimensions: { widthCm: 63, depthCm: 52, heightCm: 87, legHeightCm: 15 },
      materials: { steelThicknessMm: 5, firebrickThicknessCm: 4 },
      chimney: { diameterCm: 16.5, heightCm: 125 },
      door: { widthCm: 37, heightCm: 36 },
      baffle: { heightCm: 48, angleDeg: -2, frontGapCm: 4 },
      operation: { mode: 'medium' },
    },
  },
  // = defaultConfig (колишній 'standard'): ті самі габарити/матеріали/дверцята.
  ws6: {
    labelKey: 'presetWs6', nominalKw: 5.52,
    patch: {
      dimensions: { widthCm: 70, depthCm: 55, heightCm: 95, legHeightCm: 15 },
      materials: { steelThicknessMm: 5, firebrickThicknessCm: 4 },
      // Висота труби над дахом і вигини (totalHeightM, bends) — властивість МОНТАЖУ, а не
      // печі: жоден пресет їх не задає (раніше лише ws6 ставив 1 вигин, і пресет давав різну
      // піч залежно від того, що застосовували перед ним). Тому ws6 = defaultConfig і тут.
      chimney: { diameterCm: 17.5, heightCm: 130 },
      combustion: {
        washAsSecondary: true,
        tertiary: { enabled: false, holeCount: 8, holeDiameterCm: 0.5 },
        catalyst: { enabled: false, lightoffC: 260 },
      },
      door: { widthCm: 42, heightCm: 38 },
      baffle: { heightCm: 52, angleDeg: -2, frontGapCm: 4 },
      operation: { mode: 'medium' },
    },
  },
  ws7: {
    labelKey: 'presetWs7', nominalKw: 7.51,
    patch: {
      dimensions: { widthCm: 79, depthCm: 58, heightCm: 102, legHeightCm: 15 },
      materials: { steelThicknessMm: 5, firebrickThicknessCm: 4 },
      chimney: { diameterCm: 19, heightCm: 130 },
      door: { widthCm: 46, heightCm: 41 },
      baffle: { heightCm: 56, angleDeg: -2, frontGapCm: 4 },
      operation: { mode: 'medium' },
    },
  },
  ws8: {
    labelKey: 'presetWs8', nominalKw: 10.02,
    patch: {
      dimensions: { widthCm: 90, depthCm: 64, heightCm: 110, legHeightCm: 14 },
      materials: { steelThicknessMm: 6, firebrickThicknessCm: 5 },
      chimney: { diameterCm: 20, heightCm: 135 },
      door: { widthCm: 51, heightCm: 44 },
      baffle: { heightCm: 61, angleDeg: -2, frontGapCm: 4 },
      operation: { mode: 'medium' },
    },
  },
  ws9: {
    labelKey: 'presetWs9', nominalKw: 13.64,
    patch: {
      dimensions: { widthCm: 102, depthCm: 70, heightCm: 115, legHeightCm: 14 },
      materials: { steelThicknessMm: 6, firebrickThicknessCm: 5 },
      chimney: { diameterCm: 21, heightCm: 140 },
      door: { widthCm: 56, heightCm: 47 },
      baffle: { heightCm: 63, angleDeg: -2, frontGapCm: 4 },
      operation: { mode: 'medium' },
    },
  },
  ws10: {
    labelKey: 'presetWs10', nominalKw: 18.37,
    patch: {
      dimensions: { widthCm: 118, depthCm: 78, heightCm: 121, legHeightCm: 13 },
      materials: { steelThicknessMm: 8, firebrickThicknessCm: 6 },
      chimney: { diameterCm: 20.5, heightCm: 140 },
      door: { widthCm: 63, heightCm: 50 },
      baffle: { heightCm: 67, angleDeg: -2, frontGapCm: 4 },
      operation: { mode: 'medium' },
    },
  },
  // Прототип WS-3: той самий корпус, але порожнистий бафль, з якого повітря йде вниз, і дверцята з труби (креслення
  // 2026-12-25). НЕ входить у драбину серії: топка під новим бафлем більша (≈58 л проти ≈40 л), тож і потужність інша.
  ws3p: {
    labelKey: 'presetWs3p', nominalKw: 3.11,
    patch: {
      dimensions: { widthCm: 53, depthCm: 46, heightCm: 65, legHeightCm: 17 },
      materials: { steelThicknessMm: 4, firebrickThicknessCm: 3 },
      chimney: { diameterCm: 15, heightCm: 115 },
      door: { type: 'tube', widthCm: 28, heightCm: 28 },
      baffle: { type: 'frame', heightCm: 44.5, angleDeg: -18, frontGapCm: 17.2 },
      secondaryAir: { holeCount: 24, holeDiameterCm: 0.5 },
      thermal: { baffleRefractoryThicknessCm: 3.1, heatExchangePasses: 1 },
      operation: { mode: 'medium' },
    },
  },
};

export const defaultConfig = {
  dimensions: { widthCm: 70, depthCm: 55, heightCm: 95, legHeightCm: 15 },
  materials: { steelThicknessMm: 5, firebrickThicknessCm: 4 },
  // outlet/route/connectorLengthCm — див. rearOutletLayout нижче й
  // OUTLET_TURNS у physics-model.js. Значення за замовчуванням дорівнює
  // переможцю compareOutlets на цій самій печі (закріплено тестом 40):
  // маршрут «над піччю» → верхній вихід без зайвих поворотів.
  chimney: { diameterCm: 15, heightCm: 120, outlet: 'top', route: 'up', connectorLengthCm: 30 },
  // type: 'plate' - пластина на кутниках; 'frame' - порожниста рама з труби, повітря йде вниз (js/frame-geometry.js).
  baffle: { type: 'plate', heightCm: 58, angleDeg: 6, frontGapCm: 6 },
  primaryAir: { holeCount: 8, holeDiameterCm: 1.2, holeSpacingCm: 4, openPct: 52 },
  // holeCount/holeDiameterCm — підібрані під топку ЦІЄЇ Ж печі тим самим
  // правилом, що й autodesign (sizeSecondaryHoles): 46×Ø5 мм ≈ 9.0 см².
  // Було 10×Ø7 мм, а autodesign ставив 15×Ø3 мм ≈ 1.06 см² — 2.7 % площі всіх
  // входів повітря (див. SECONDARY_AREA_PER_LITER_CM2 нижче).
  // bottomIntake — нижній вхід secondary (канал під днищем + повзун спереду);
  // manifoldHeightCm — висота профілю цього каналу.
  secondaryAir: {
    holeCount: 46, holeDiameterCm: 0.5, holeSpacingCm: 2.4,
    channelWidthCm: 5, channelDepthCm: 4, preheatLengthCm: 55, manifoldHeightCm: 4,
    bottomIntake: true,
  },
  airWash: {
    gapCm: 1.4, intakePct: 60, slotWidthPct: 94,
    channelWidthCm: 4, channelDepthCm: 4, preheatLengthCm: 45,
  },
  flow: { visible: false, animated: true, aero: false },
  visibility: { firebrick: true, baffle: true, airChannels: true, chimney: true, section: false, grid: true, thermal: false, shields: false },
  explode: { enabled: false, distanceCm: 18 },
  operation: { mode: 'medium', secondaryAirPct: 55, flameIntensity: 0.62 },
  thermal: {
    insulationThicknessCm: 3,
    baffleRefractoryThicknessCm: 3,
    targetCombustionTempC: 850,
    heatExchangePasses: 2,
  },
  testBurn: {
    loadMode: 'auto', woodSpecies: 'birch', woodMoisturePct: 15, loadKg: 8, measuredBurnHours: 7.5,
    measuredUsefulHeatKwh: 0, flueTempC: 260, stoveTopTempC: 420, glassTempC: 180, smokeOpacityPct: 5,
  },
  viewMode: '3d',
  // preferredWidthCm/preferredHeightCm — останній НАВМИСНО обраний розмір
  // дверцят (слайдер або пресет). Автопроєктування (autodesign.js) обрізає
  // widthCm/heightCm лише коли фасад замалий, і завжди рахує від preferred,
  // а не від уже обрізаного значення — інакше зменшена й потім знову
  // збільшена піч лишалась із крихітними дверцятами назавжди.
  // glass: false - дверцята без скла (суцільна сталева панель), тоді air-wash не робиться взагалі (hasDoorGlass).
  // type: 'strip' - рама зі смуги; 'tube' - рама з труби 40×40×3, скло з боку печі, дверцята опущено до поду.
  door: { type: 'strip', widthCm: 42, heightCm: 38, preferredWidthCm: 42, preferredHeightCm: 38, frameThicknessCm: 3, glassInsetCm: 2, glass: true, openAngleDeg: 70, hingeSide: 'left', isOpen: false },
  camera: { fov: 50, distance: 270, targetY: 60 },
  calibration: { enabled: false, damping: 0.75, globalScale: 1, modeScale: {}, samples: 0, updated: null, excludeStartUp: true, modelVersion: null },
  room: { purpose: 'room', inputMode: 'area', volumeM3: 60, areaM2: 22, ceilingM: 2.7 },
  colors: {
    steel: '#3a3d43', steelRoughness: 0.34, steelMetalness: 0.78,
    brick: '#cdbf9e', glass: '#8ca7be', floor: '#1c1e22',
    flameCore: '#ffa04d', handle: '#d6d6d6',
  },
};

// Версія формату збереженого/експортованого конфігу. 1 = без поля (усе, що було до
// цієї версії); 2 = додано schemaVersion і calibration.modelVersion. Завантажувач
// (persist.js) читає й старі, і невідомі форми: усе, чого нема в схемі, відкидається.
export const SCHEMA_VERSION = 2;

// Усі режими роботи — єдине джерело (калібрування, санітизація modeScale).
export const OPERATION_MODES = Object.keys(OPERATION_PRESETS);

// Допустимі значення рядкових полів (шлях -> набір). normalizeConfig і sanitize.js
// беруть їх звідси, щоб списки не розходились.
export const CONFIG_ENUMS = {
  'chimney.outlet': ['top', 'rear'],
  'chimney.route': ['up', 'wall'],
  'baffle.type': ['plate', 'frame'],
  'door.type': ['strip', 'tube'],
  'door.hingeSide': ['left', 'right'],
  'operation.mode': OPERATION_MODES,
  'testBurn.loadMode': ['auto', 'manual'],
  'testBurn.woodSpecies': ['birch', 'oak', 'pine', 'spruce', 'alder'],
  viewMode: ['3d', 'drawing-front', 'drawing-side', 'drawing-top'],
  'room.purpose': ['sauna', 'room', 'workshop'],
  'room.inputMode': ['volume', 'area'],
};
export const COLOR_RE = /^#[0-9a-fA-F]{6}$/;

// Повна форма конфігу: defaultConfig + поля, які створює normalizeConfig, але яких
// нема в defaultConfig (combustion, chimney.totalHeightM/bends). Типи беруться з
// прикладних значень. Це «білий список» для sanitize.js.
export const CONFIG_SCHEMA = {
  ...defaultConfig,
  chimney: { ...defaultConfig.chimney, totalHeightM: 5, bends: 0 },
  combustion: {
    washAsSecondary: true,
    tertiary: { enabled: false, holeCount: 8, holeDiameterCm: 0.5 },
    catalyst: { enabled: false, lightoffC: 260 },
  },
};

// Опорна піч посилання «Поділитися» (js/link.js): кожне поле конфігу та його значення.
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

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
// Ключі, якими JSON ззовні може підмінити прототип. Ніколи не копіюємо.
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

// Глибина злиття обмежена: легітимний конфіг має <=4 рівні, а патч ззовні недовірений.
export function deepMerge(base, patch, depth = 0) {
  const out = Array.isArray(base) ? [...base] : { ...(isObj(base) ? base : {}) };
  // Патч не-об'єкт (число, рядок, масив, null) нічого не змінює: Object.keys("abc")
  // раніше розсипав рядок на ключі 0,1,2.
  if (!isObj(patch) || depth > 32) return out;
  for (const k of Object.keys(patch)) {
    if (FORBIDDEN_KEYS.has(k)) continue; // out['__proto__'] = ... міняло прототип результату
    const v = patch[k];
    if (isObj(v)) out[k] = deepMerge(base?.[k], v, depth + 1);
    else out[k] = v;
  }
  return out;
}

export function getByPath(obj, path) { return path.split('.').reduce((a, p) => a?.[p], obj); }
export function setByPath(obj, path, value) {
  const keys = path.split('.'); const last = keys.pop();
  const t = keys.reduce((a, p) => (a[p] ??= {}), obj); t[last] = value;
}

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
// `+x ?? d` і `x == null ? d : +x` обидва пропускають NaN: якщо x — рядок
// на кшталт "abc" (пошкоджений share-лінк, вручну відредагований JSON),
// `+"abc"` дає NaN, а `??`/`== null` перевіряють лише null/undefined, не
// NaN. safeNum ловить це явно й повертає безпечне значення за замовчуванням.
const safeNum = (v, def) => { const n = +v; return Number.isFinite(n) ? n : def; };
const PI_C = Math.PI;
const round1 = (v) => Math.round(v * 10) / 10;
const round2 = (v) => Math.round(v * 100) / 100;

// Гарантує, що кожна секція зі схеми - звичайний об'єкт. `cfg.x ??= {}` не рятує,
// коли x = null/число/рядок/масив (з share-лінка чи JSON): тоді `cfg.x.y` кидало
// TypeError, і ініціалізація падала мовчки. Реальна причина - довіра до форми входу.
function ensureShape(target, schema) {
  for (const key of Object.keys(schema)) {
    if (!isObj(schema[key])) continue;
    if (!isObj(target[key])) target[key] = {};
    ensureShape(target[key], schema[key]);
  }
}

export function normalizeConfig(cfg) {
  if (!isObj(cfg)) cfg = {};
  ensureShape(cfg, CONFIG_SCHEMA);
  cfg.schemaVersion = SCHEMA_VERSION;
  cfg.dimensions.widthCm = clamp(+cfg.dimensions.widthCm || 70, 30, 140);
  cfg.dimensions.depthCm = clamp(+cfg.dimensions.depthCm || 55, 30, 120);
  cfg.dimensions.heightCm = clamp(+cfg.dimensions.heightCm || 95, 40, 180);
  cfg.dimensions.legHeightCm = clamp(+cfg.dimensions.legHeightCm || 0, 0, 40);

  // міграція зі старого формату (см → мм)
  if (cfg.materials.steelThicknessMm == null && cfg.materials.steelThicknessCm != null) {
    cfg.materials.steelThicknessMm = cfg.materials.steelThicknessCm * 10;
  }
  cfg.materials.steelThicknessMm = clamp(Math.round(+cfg.materials.steelThicknessMm || 5), 3, 8);
  cfg.materials.firebrickThicknessCm = clamp(+cfg.materials.firebrickThicknessCm || 4, 2, 8);

  cfg.chimney.diameterCm = clamp(+cfg.chimney.diameterCm || 15, 10, 25);
  cfg.chimney.heightCm = clamp(+cfg.chimney.heightCm || 120, 100, 150);
  cfg.chimney.totalHeightM = clamp(+cfg.chimney.totalHeightM || 5, 2, 12);
  cfg.chimney.bends = clamp(Math.round(+cfg.chimney.bends || 0), 0, 4);
  // Вихід труби: 'top' (крізь кришку) або 'rear' (комір у задній панелі).
  // Маршрут: 'up' (вертикаль над піччю крізь стелю) або 'wall' (у стінний
  // димохід позаду). Будь-яке інше/пошкоджене значення — безпечний дефолт.
  cfg.chimney.outlet = CONFIG_ENUMS['chimney.outlet'].includes(cfg.chimney.outlet) ? cfg.chimney.outlet : 'top';
  cfg.chimney.route = CONFIG_ENUMS['chimney.route'].includes(cfg.chimney.route) ? cfg.chimney.route : 'up';
  // Горизонтальний одностінний патрубок від печі до вертикалі. 15–150 см —
  // фізичні межі UI; практична рекомендація — ≤ CONNECTOR_MAX_CM (thresholds.js,
  // 40 см): довша горизонталь гірше тягне й збирає сажу. Тому довший патрубок
  // дає попередження CONNECTOR_LONG, а не мовчазний клемп. Це НЕ вимога норми.
  cfg.chimney.connectorLengthCm = clamp(Math.round(safeNum(cfg.chimney.connectorLengthCm, 30)), 15, 150);

  cfg.combustion ??= {};
  cfg.combustion.washAsSecondary = cfg.combustion.washAsSecondary !== false;
  cfg.combustion.tertiary ??= {};
  cfg.combustion.tertiary.enabled = Boolean(cfg.combustion.tertiary.enabled);
  cfg.combustion.tertiary.holeCount = clamp(Math.round(+cfg.combustion.tertiary.holeCount || 8), 2, 30);
  cfg.combustion.tertiary.holeDiameterCm = clamp(+cfg.combustion.tertiary.holeDiameterCm || 0.5, 0.2, 1.5);
  cfg.combustion.catalyst ??= {};
  cfg.combustion.catalyst.enabled = Boolean(cfg.combustion.catalyst.enabled);
  cfg.combustion.catalyst.lightoffC = clamp(+cfg.combustion.catalyst.lightoffC || 260, 150, 500);
  // Міграція: поле areaCm2 було мертвим (жодного споживача) і прибране зі схеми;
  // старі збережені/імпортовані значення мовчки відкидаємо, без помилки.
  delete cfg.combustion.catalyst.areaCm2;

  // Старі й пошкоджені конфіги без type - стара конструкція: збережена піч не має мовчки стати іншою.
  cfg.baffle.type = cfg.baffle.type === 'frame' ? 'frame' : 'plate';
  const frame = isFrameBaffle(cfg);
  cfg.baffle.heightCm = clamp(+cfg.baffle.heightCm || 58, 20, 120);
  // Рама: нахил сталий, а прохід спереду - третина глибини печі й більше (у пластини це вузька щілина).
  cfg.baffle.angleDeg = frame ? -BAFFLE_FRAME.slopeDeg : clamp(+cfg.baffle.angleDeg || 0, -20, 30);
  cfg.baffle.frontGapCm = clamp(+cfg.baffle.frontGapCm || 6, 2, frame ? 70 : 15);
  delete cfg.baffle.airflowPct; // колишня друга заслінка вторинного повітря: такої деталі немає, повітря регулює лише повзун спереду

  cfg.primaryAir.holeCount = clamp(Math.round(+cfg.primaryAir.holeCount || 8), 3, 14);
  cfg.primaryAir.holeDiameterCm = clamp(+cfg.primaryAir.holeDiameterCm || 1.2, 0.6, 2.5);
  cfg.primaryAir.holeSpacingCm = clamp(+cfg.primaryAir.holeSpacingCm || 4, 2, 8);
  cfg.primaryAir.openPct = clamp(safeNum(cfg.primaryAir.openPct, 52), 0, 100);

  // Стеля 60 отворів була штучною: під топку 370 л (workshop) чесно потрібно
  // ~30 см², тобто 154×Ø5 мм у два ряди. 240 — це межа від дурниці, а не
  // «робочий діапазон» (крок і кількість рядів рахує secondaryHolePattern).
  cfg.secondaryAir.holeCount = clamp(Math.round(+cfg.secondaryAir.holeCount || 10), 8, 240);
  cfg.secondaryAir.holeDiameterCm = clamp(+cfg.secondaryAir.holeDiameterCm || 0.7, 0.25, 5);
  cfg.secondaryAir.holeSpacingCm = clamp(+cfg.secondaryAir.holeSpacingCm || 2.4, 0.6, 6);
  cfg.secondaryAir.channelWidthCm = clamp(+cfg.secondaryAir.channelWidthCm || 5, 2, 12);
  cfg.secondaryAir.channelDepthCm = clamp(+cfg.secondaryAir.channelDepthCm || 4, 2, 10);
  cfg.secondaryAir.preheatLengthCm = clamp(+cfg.secondaryAir.preheatLengthCm || 55, 15, 140);
  cfg.secondaryAir.manifoldHeightCm = clamp(+cfg.secondaryAir.manifoldHeightCm || 4, 2, 10);
  // Нижній вхід secondary (канал під днищем): типово увімкнений, вимикається
  // лише явним false — пошкоджений конфіг не має мовчки лишати піч без нього.
  cfg.secondaryAir.bottomIntake = cfg.secondaryAir.bottomIntake !== false;

  cfg.airWash.gapCm = clamp(+cfg.airWash.gapCm || 1.4, 0.5, 3);
  cfg.airWash.intakePct = clamp(safeNum(cfg.airWash.intakePct, 60), 0, 100);
  cfg.airWash.slotWidthPct = clamp(+cfg.airWash.slotWidthPct || 94, 40, 100);
  cfg.airWash.channelWidthCm = clamp(+cfg.airWash.channelWidthCm || 4, 2, 10);
  cfg.airWash.channelDepthCm = clamp(+cfg.airWash.channelDepthCm || 4, 2, 10);
  cfg.airWash.preheatLengthCm = clamp(+cfg.airWash.preheatLengthCm || 45, 15, 120);

  cfg.flow.visible = Boolean(cfg.flow.visible);
  cfg.flow.animated = cfg.flow.animated !== false;
  cfg.flow.aero = Boolean(cfg.flow.aero);

  for (const k of ['firebrick', 'baffle', 'airChannels', 'chimney', 'section', 'grid', 'thermal', 'shields']) cfg.visibility[k] = Boolean(cfg.visibility[k]);
  cfg.explode.enabled = Boolean(cfg.explode.enabled);
  cfg.explode.distanceCm = clamp(+cfg.explode.distanceCm || 18, 5, 40);

  if (typeof cfg.operation.mode !== 'string' || !Object.hasOwn(OPERATION_PRESETS, cfg.operation.mode)) cfg.operation.mode = 'medium';
  if (!CONFIG_ENUMS.viewMode.includes(cfg.viewMode)) cfg.viewMode = '3d';
  cfg.operation.secondaryAirPct = clamp(safeNum(cfg.operation.secondaryAirPct, 55), 0, 100);
  cfg.operation.flameIntensity = clamp(safeNum(cfg.operation.flameIntensity, 0.62), 0, 1);

  cfg.thermal ??= {};
  cfg.thermal.insulationThicknessCm = clamp(safeNum(cfg.thermal.insulationThicknessCm, 3), 0, 8);
  cfg.thermal.baffleRefractoryThicknessCm = clamp(safeNum(cfg.thermal.baffleRefractoryThicknessCm, 3), 0, 8);
  cfg.thermal.targetCombustionTempC = clamp(+cfg.thermal.targetCombustionTempC || 850, 600, 1100);
  cfg.thermal.heatExchangePasses = clamp(Math.round(+cfg.thermal.heatExchangePasses || 2), 1, 4);

  // дверцята не більші за фасад
  cfg.door.widthCm = clamp(+cfg.door.widthCm || 42, 20, 70);
  cfg.door.heightCm = clamp(+cfg.door.heightCm || 38, 20, 70);
  cfg.door.preferredWidthCm = clamp(+cfg.door.preferredWidthCm || cfg.door.widthCm, 20, 70);
  cfg.door.preferredHeightCm = clamp(+cfg.door.preferredHeightCm || cfg.door.heightCm, 20, 70);
  cfg.door.type = cfg.door.type === 'tube' ? 'tube' : 'strip';
  // Рама з труби: ширина рами й відступ скла задані самою трубою.
  const tube = isTubeDoor(cfg);
  cfg.door.frameThicknessCm = tube ? TUBE_DOOR.tubeCm : clamp(+cfg.door.frameThicknessCm || 3, 1, 6);
  cfg.door.glassInsetCm = tube ? TUBE_DOOR.tubeCm - TUBE_DOOR.glassOverCm : clamp(+cfg.door.glassInsetCm || 2, 0.5, 6);
  // Скло типово є; вимикає лише явне false - пошкоджений конфіг не має мовчки прибрати скло й air-wash.
  cfg.door.glass = cfg.door.glass !== false;
  cfg.door.openAngleDeg = clamp(+cfg.door.openAngleDeg || 70, 30, 120);
  cfg.door.hingeSide = cfg.door.hingeSide === 'right' ? 'right' : 'left';
  cfg.door.isOpen = Boolean(cfg.door.isOpen);

  cfg.camera.fov = clamp(+cfg.camera.fov || 50, 35, 85);  cfg.camera.distance = clamp(+cfg.camera.distance || 270, 140, 500);
  cfg.camera.targetY = clamp(+cfg.camera.targetY || 60, 20, 180);
  cfg.testBurn.loadMode = cfg.testBurn.loadMode === 'manual' ? 'manual' : 'auto';
  cfg.testBurn.woodSpecies = CONFIG_ENUMS['testBurn.woodSpecies'].includes(cfg.testBurn.woodSpecies) ? cfg.testBurn.woodSpecies : 'birch';
  cfg.testBurn.woodMoisturePct = clamp(+cfg.testBurn.woodMoisturePct || 15, 8, 35);
  cfg.testBurn.loadKg = clamp(+cfg.testBurn.loadKg || 8, 1, 30);
  cfg.testBurn.measuredBurnHours = clamp(+cfg.testBurn.measuredBurnHours || 7.5, 0.1, 30);
  cfg.testBurn.measuredUsefulHeatKwh = clamp(+cfg.testBurn.measuredUsefulHeatKwh || 0, 0, 100);
  cfg.testBurn.flueTempC = clamp(+cfg.testBurn.flueTempC || 260, 20, 800);
  cfg.testBurn.stoveTopTempC = clamp(+cfg.testBurn.stoveTopTempC || 420, 20, 1000);
  cfg.testBurn.glassTempC = clamp(+cfg.testBurn.glassTempC || 180, 20, 600);
  // safeNum, а не `|| 5`: 0 % — коректне значення («дим вимкнено»), а не «не задано».
  cfg.testBurn.smokeOpacityPct = clamp(safeNum(cfg.testBurn.smokeOpacityPct, 5), 0, 100);

  cfg.calibration ??= {};
  cfg.calibration.enabled = Boolean(cfg.calibration.enabled);
  cfg.calibration.damping = clamp(safeNum(cfg.calibration.damping, 0.75), 0, 1);
  cfg.calibration.globalScale = clamp(+cfg.calibration.globalScale || 1, 0.5, 2);
  // modeScale: лише відомі режими й скінченні числа в межах +-20 % (як у calibrateFromLog).
  // Довільні ключі потрапляли в innerHTML панелі калібрування (DOM-XSS через share-лінк).
  const rawModeScale = isObj(cfg.calibration.modeScale) ? cfg.calibration.modeScale : {};
  cfg.calibration.modeScale = {};
  for (const m of OPERATION_MODES) {
    const v = rawModeScale[m];
    if (Object.hasOwn(rawModeScale, m) && typeof v === 'number' && Number.isFinite(v)) cfg.calibration.modeScale[m] = clamp(v, 0.8, 1.2);
  }
  cfg.calibration.samples = clamp(Math.round(+cfg.calibration.samples || 0), 0, 100000);
  // Версія моделі, проти якої зроблено калібрування (null = невідомо: до версіювання).
  const calModel = Math.round(+cfg.calibration.modelVersion);
  cfg.calibration.modelVersion = calModel >= 1 && calModel <= 1e6 ? calModel : null;
  cfg.calibration.updated = typeof cfg.calibration.updated === 'string' && cfg.calibration.updated.length <= 40 ? cfg.calibration.updated : null;
  cfg.calibration.excludeStartUp = cfg.calibration.excludeStartUp !== false;
  // Кольори йдуть у THREE.Color/CSS: лише #rrggbb, інше - значення за замовчуванням.
  for (const [k, def] of Object.entries(defaultConfig.colors)) {
    if (typeof def === 'string') cfg.colors[k] = typeof cfg.colors[k] === 'string' && COLOR_RE.test(cfg.colors[k]) ? cfg.colors[k] : def;
    else cfg.colors[k] = clamp(safeNum(cfg.colors[k], def), 0, 1);
  }
  cfg.room.purpose = CONFIG_ENUMS['room.purpose'].includes(cfg.room.purpose) ? cfg.room.purpose : 'room';
  cfg.room.inputMode = cfg.room.inputMode === 'area' ? 'area' : 'volume';
  cfg.room.volumeM3 = clamp(+cfg.room.volumeM3 || 60, 3, 1000);
  cfg.room.areaM2 = clamp(+cfg.room.areaM2 || 30, 2, 500);
  cfg.room.ceilingM = clamp(+cfg.room.ceilingM || 2.7, 2, 5);
  return cfg;
}

// Дверцята ПЕРЕКРИВАЮТЬ отвір на DOOR_OVERLAP_CM з кожного боку — інакше
// ущільнювальному шнуру нема до чого притискатись. Раніше було навпаки:
// openingW = doorW + 0.8, тобто отвір на 4 мм БІЛЬШИЙ за дверцята з кожного
// боку — стулка провалювалась усередину, а шнур по периметру отвору не
// затискався взагалі. Єдине джерело для 3D (stove-builder.js) і BOM (bom.js):
// обидва мають будувати той самий отвір.
export const DOOR_OVERLAP_CM = 1.5;

// Найбільші дверцята. Планкам збоку лишається 2,8 см передньої стінки між боковинами без їхнього шва: там петлі й зачіп засувки.
export const doorMaxCm = (cfg, steelCm) => (isTubeDoor(cfg) ? tubeDoorMaxCm(cfg)
  : { w: +cfg.dimensions.widthCm - Math.max(steelCm * 4, 5.6 + 2 * (steelCm + shellLipCm(steelCm))), h: +cfg.dimensions.heightCm - steelCm * 4 });

// steelCm передає викликач: у 3D товщина листа додатково обмежена габаритами.
export function doorOpening(cfg, steelCm) {
  const w = +cfg.dimensions.widthCm;
  const h = +cfg.dimensions.heightCm;
  const tube = isTubeDoor(cfg), max = doorMaxCm(cfg, steelCm);
  const doorW = Math.max(20, Math.min(+cfg.door.widthCm, max.w));
  const doorH = Math.max(20, Math.min(+cfg.door.heightCm, max.h));
  const openingW = clamp(doorW - DOOR_OVERLAP_CM * 2, 10, Math.max(10, w - steelCm * 2));
  const openingH = clamp(doorH - DOOR_OVERLAP_CM * 2, 10, Math.max(10, h - steelCm * 2));
  // Дверцята з труби стоять низько, одразу над відкритою заслінкою повітря до дров: попіл вигрібають крізь них.
  const openingBottom = tube ? tubeDoorAirSlots(cfg).openingBottom : Math.max(steelCm, h * 0.48 - openingH / 2);
  const openingTop = Math.min(h - steelCm, openingBottom + openingH);
  const sideW = Math.max(steelCm, (w - openingW) / 2);
  return { doorW, doorH, openingW, openingH, openingBottom, openingTop, sideW };
}

// Чи є в дверцятах скло. Без скла air-wash не потрібен і не робиться: ні щілини, ні козирка, заслінки, осі, кілець,
// ручки й отворів (BOM, 3D, DXF, шви), а у фізиці його площа дорівнює нулю.
export const hasDoorGlass = (cfg) => cfg?.door?.glass !== false;

// Розмір скла дверцят (без скла - суцільної панелі на його місці), см. Єдине джерело для BOM, 3D і ширини щілини air-wash.
export function doorGlassSize(cfg, steelCm) {
  const { doorW, doorH } = doorOpening(cfg, steelCm);
  const inset = +cfg.door.glassInsetCm;
  return { wCm: Math.max(1, doorW - inset * 2), hCm: Math.max(1, doorH - inset * 2) };
}

// Центр дверцят по висоті. Дверцята зі смуги: 48 % висоти корпусу (як було завжди), з труби - середина їхнього отвору.
export function doorCenterY(cfg, steelCm) {
  if (!isTubeDoor(cfg)) return +cfg.dimensions.heightCm * 0.48;
  const o = doorOpening(cfg, steelCm);
  return o.openingBottom + o.openingH / 2;
}

// Дверцята з труби: положення кожної деталі, см. u - від середини дверцят до ручки, v - від середини вгору,
// q - від зовнішньої грані передньої стінки назовні. Скло стоїть з боку печі. Петлі - на боці -u (hingeSide дзеркалить).
export function tubeDoorLayout(cfg, steelCm) {
  const D = TUBE_DOOR, o = doorOpening(cfg, steelCm), pane = doorGlassSize(cfg, steelCm), T = D.tubeCm;
  const halfW = o.doorW / 2, halfH = o.doorH / 2, back = D.gapCm, front = D.gapCm + T;
  const glassQ = back - D.tapeCm - D.glassTCm / 2, stack = 2 * D.tapeCm + D.glassTCm;
  const ropeW = o.doorW - 2 * D.ropeInsetCm, ropeH = o.doorH - 2 * D.ropeInsetCm;
  const leverU = halfW - D.leverInCm, leverQ = front + D.leverOutCm + D.leverTCm / 2;
  const hookU = halfW + D.hookInCm, hookQ = front + D.leverOutCm + D.leverTCm;
  return {
    ...o, centerY: o.openingBottom + o.openingH / 2, T, wallT: D.wallCm, back, front, windowW: o.doorW - 2 * T, windowH: o.doorH - 2 * T,
    frame: { q: (back + front) / 2, cutW: o.doorW, cutH: o.doorH },
    rope: { w: ropeW, h: ropeH, dCm: D.ropeCm, lenCm: 2 * (ropeW + ropeH) },
    glass: { w: pane.wCm, h: pane.hCm, t: D.glassTCm, q: glassQ },
    // Притиски скла на вертикальних боках: ніжка до рами, полиця накриває скло.
    clip: { len: Math.max(4, o.doorH - 2 * T - D.clipShortCm), blank: D.clipBlankCm, t: D.clipTCm, bend: D.clipBendCm, hole: D.clipHoleCm, holeEnd: D.clipHoleEndCm, pilot: D.clipPilotCm,
      u: pane.wCm / 2 + 0.25, shelfW: 1.7, q: back - stack - D.clipTCm / 2, legH: stack },
    stop: { len: D.stopLenCm, w: D.stopWCm, t: D.stopTCm, u: pane.wCm / 2 - 4, v: -pane.hCm / 2 - D.tapeFreeCm - D.stopTCm / 2, q: back - D.stopWCm / 2 },
    // Стрічка: по колу скла, ще раз на упорах і під притисками.
    tape: { w: D.tapeWCm, t: D.tapeFreeCm, lenCm: 2 * (pane.wCm + pane.hCm) + 2 * Math.max(4, o.doorH - 2 * T - D.clipShortCm) + 2 * D.stopLenCm },
    hinge: { d: D.hingeDCm, len: D.hingeLenCm, u: -halfW - D.hingeOutCm, v: o.doorH * D.hingePitchShare / 2, q: D.hingeDCm / 2 + D.clipTCm },
    lever: { w: D.leverWCm, h: D.leverHCm, t: D.leverTCm, holeX: D.leverHoleXCm, holeY: D.leverHoleYCm, holeR: D.leverHoleCm / 2, u: leverU - D.leverHoleXCm + D.leverWCm / 2, v: D.leverHCm / 2 - D.leverHoleYCm, q: leverQ, boltU: leverU },
    rod: { d: D.rodDCm, u: leverU, v: -D.rodDCm * 1.5, q0: leverQ + D.leverTCm / 2, out: D.rodOutCm, down: D.rodDownCm },
    hook: { w: D.hookWCm, t: D.hookTCm, u: hookU, v: -D.hookDownCm, qOut: hookQ + D.hookTCm, lip: D.hookLipCm + D.hookTCm, blank: D.hookBlankCm, bend: D.hookBendCm },
    pin: { d: D.pinDCm, len: D.pinLenCm, u: leverU - D.pinLeftCm, v: -D.pinDownCm, q: front + D.pinLenCm / 2 }, // упор опущеного важеля
    rib: { len: o.doorW - D.ribShortCm, w: D.ribWCm, t: D.ribTCm, v: halfH + D.ribUpCm + D.ribTCm / 2, up: D.ribUpCm },
    // Отвори, які свердлять у трубах рами до зварювання: від зовнішнього краю рами й від її середини.
    drill: { screwIn: D.clipScrewInCm, screwV: Math.max(4, o.doorH - 2 * T - D.clipShortCm) / 2 - D.clipHoleEndCm, screwD: D.threadDrillCm, studIn: D.leverInCm, studD: D.studDCm },
  };
}

// Кутник опори бафля — рівнобокий профіль, а НЕ смужка завтовшки з лист.
// Полиця (leg) мусить дати опору ≥ 2×тепловий зазір + 10 мм (buildFitPlan/F2
// у production.js), інакше бафль провалюється при нагріві. L25×25×3 — типовий
// ряд для топок до ~120 см; на найбільших печах (140×120×180 і подібні) беремо
// L30×30×3, бо тепловий зазор там більший. Єдине джерело для 3D
// (stove-builder.js) і BOM (bom.js), щоб полиця в 3D і опора в кресленні збігались.
export function baffleAngleSizeCm(cfg) {
  const w = +cfg?.dimensions?.widthCm || 70;
  const d = +cfg?.dimensions?.depthCm || 55;
  const h = +cfg?.dimensions?.heightCm || 95;
  // Полиця, що лишається за вертикальною полицею кутника, мусить тримати пластину й тоді, коли та зсунута до іншої стінки.
  if (w >= 130) return { legCm: 4, tCm: 0.4 };
  const big = w >= 90 || d >= 100 || h >= 150;
  return { legCm: big ? 3 : 2.5, tCm: 0.3 };
}

// Геометрія ЗАДНЬОГО виходу — єдине джерело для 3D (stove-builder.js), BOM і
// креслення (bom.js), валідатора (validateConfig) та оптимізатора
// (physics-model.js:optimizeConfig). Комір мусить стояти ВИЩЕ поверненого
// бафля разом із refractory-плитою над ним і нижче кришки; якщо ці дві умови
// несумісні — fits === false, і задній вихід фізично неможливий (на корпусі
// 40 см — завжди, на 50 см — приблизно в половині випадків).
// Одиниці — сантиметри, початок координат — низ корпусу (без ніжок).
export function rearOutletLayout(cfg) {
  const w = +cfg?.dimensions?.widthCm || 70;
  const d = +cfg?.dimensions?.depthCm || 55;
  const h = +cfg?.dimensions?.heightCm || 95;
  const steelMm = +cfg?.materials?.steelThicknessMm || 5;
  // Та сама формула товщини листа, що й у stove-builder.js: на малій печі
  // лист «підрізається» габаритами, інакше 8 мм у корпусі 30 см — це стіна.
  const steelT = Math.min(steelMm / 10, w / 6, d / 6, h / 8);
  const refrT = clamp(safeNum(cfg?.thermal?.baffleRefractoryThicknessCm, 3), 0, 8);
  const chimR = (+cfg?.chimney?.diameterCm || 15) / 2;
  const collarR = chimR * 1.08;
  const innerD = Math.max(10, d - steelT * 2);
  const gap = Math.min(+cfg?.baffle?.frontGapCm || 6, innerD * 0.45);
  const baffleY = Math.max(steelT * 4, Math.min(h - steelT * 2, +cfg?.baffle?.heightCm || 58));
  // Повернутий бафль піднімає свій ЗАДНІЙ край — саме він і заважає коміру.
  const tilt = Math.max(0, Math.sin((+cfg?.baffle?.angleDeg || 0) * Math.PI / 180)) * Math.max(8, innerD - gap) / 2;
  // Рама з труби нахилена навпаки: біля задньої стінки в неї НИЗЬКИЙ край, комір стоїть просто над ним.
  const frame = isFrameBaffle(cfg) ? baffleFrameLayout(cfg) : null;
  const minY = frame ? frame.y0 + frameRearRise(frame.a, frame.topN) + collarR : baffleY + tilt + steelT / 2 + refrT + collarR + 1;
  const yCm = Math.max(minY, h - steelT - collarR - 2);
  const connectorCm = clamp(Math.round(safeNum(cfg?.chimney?.connectorLengthCm, 30)), 15, 150);
  const teeH = chimR * 2.6;
  return {
    yCm, chimR, collarR, steelT, connectorCm, teeH,
    zBack: -d / 2,
    teeZ: -d / 2 - connectorCm,
    fits: yCm + collarR <= h - steelT + (frame ? 1e-9 : 0),
  };
}

// Вісь верхнього виходу труби по глибині (z від середини печі). Рама: ближче до задньої стінки, щоб гази йшли над
// бафлем назад, а не просто в трубу. Єдине джерело для 3D, BOM, креслення й перевірок.
export function flueAxisZ(cfg) {
  const d = +cfg.dimensions.depthCm;
  if (!isFrameBaffle(cfg)) {
    // Мілкий корпус із товстою трубою: отвір під комір не заходить на задню стінку, лишається 5 мм.
    const s = Math.min((+cfg.materials.steelThicknessMm || 5) / 10, +cfg.dimensions.widthCm / 6, d / 6, +cfg.dimensions.heightCm / 8);
    return Math.max(-d * 0.2, -d / 2 + s + flueCollarLayout(+cfg.chimney.diameterCm).holeCm / 2 + 0.5);
  }
  const steelT = baffleFrameLayout(cfg).zRear + d / 2;
  return -d / 2 + steelT + Math.max((d - steelT * 2) * BAFFLE_FRAME.flueShare, +cfg.chimney.diameterCm / 2 * 1.08 + 1.5);
}

// ---------------------------------------------------------------------------
// SECONDARY: отвори поперечної труби під бафлем
// ---------------------------------------------------------------------------
// Площа вторинних отворів масштабується від ОБСЯГУ ТОПКИ: від нього ж залежить
// швидкість горіння, а отже й витрата повітря. 0.082 см²/л дає на Standard
// (топка ≈98 л) 8.0 см² — середина оцінки 6–10 см², яку дає баланс повітря:
// ≈2 кг/год дров × 6 кг повітря/кг × λ 2.2 ≈ 26 кг/год ≈ 22 м³/год, з них
// ~20 % крізь трубу secondary при ~1.6 м/с у отворі (решта — primary і
// air-wash, який у моделі теж рахується як вторинне повітря).
// Старе правило (1 % обсягу, стеля 4 см²) давало 15×Ø3 мм = 1.06 см², тобто
// 2.7 % площі ВСІХ входів повітря. Через це повзунок повітря бафля рухав
// у моделі λ 2.01→2.46 — залізо з такими отворами цього дати не могло.
export const SECONDARY_AREA_PER_LITER_CM2 = 0.082;
// Свердла, якими це реально свердлять. Беремо НАЙМЕНШЕ, яким потрібна
// кількість отворів ще влазить в один ряд: багато дрібних струменів
// перемішують газ краще за кілька великих.
export const SECONDARY_DRILLS_CM = [0.3, 0.4, 0.5];
// Перемичка між отворами ≥ 1.2×Ø (крок ≥ 2.2×Ø): інакше труба Ø32×1.5 рветься
// по ряду отворів. Понад два ряди не робимо — це вже не труба, а решето.
const HOLE_PITCH_FACTOR = 2.2;
const MAX_HOLE_ROWS = 2;

// Стояки й перемички вторинного повітря (пластина): ширина профілю, його середина й внутрішня грань від осі печі.
const SECONDARY_ARM_WALL_CM = 0.3;
function secondaryChannelX(cfg) {
  const w = +cfg?.dimensions?.widthCm || 70, d = +cfg?.dimensions?.depthCm || 55, h = +cfg?.dimensions?.heightCm || 95;
  const steelT = Math.min((+cfg?.materials?.steelThicknessMm || 5) / 10, w / 6, d / 6, h / 8);
  const chW = clamp(safeNum(cfg?.secondaryAir?.channelWidthCm, 5), 2, 12), x = Math.max(2, Math.max(10, w - steelT * 2) / 2 - chW / 2 - 1);
  return { chW, x, faceX: x - chW / 2 };
}
// Довжина поперечної труби: кінці стоять у перемичках і не доходять до їхньої зовнішньої стінки до 15 мм - туди заходить повітря
// й росте гаряча труба. Одна формула для 3D, BOM і таблиці посадок.
export function secondaryTubeLengthCm(cfg) {
  const { chW, x } = secondaryChannelX(cfg);
  return 2 * (x + chW / 2 - SECONDARY_ARM_WALL_CM - Math.min(1.5, (chW - 2 * SECONDARY_ARM_WALL_CM) / 3));
}
// Отвори - лише між перемичками, за 1 см від їхніх граней: отвір усередині перемички в топку не дує.
export const secondaryHoleSpanCm = (cfg) => Math.max(4, 2 * (secondaryChannelX(cfg).faceX - 1));

// Підбір отворів під топку: найменше свердло, яким потрібна площа ще влазить
// в один ряд; якщо не влазить і найбільшим — два ряди. spanCm - довжина, на якій стоять отвори.
export function sizeSecondaryHoles(fireboxLiters, spanCm) {
  const target = clamp(safeNum(fireboxLiters, 40) * SECONDARY_AREA_PER_LITER_CM2, 0.8, 60);
  const len = clamp(safeNum(spanCm, 60), 4, 140);
  const last = SECONDARY_DRILLS_CM[SECONDARY_DRILLS_CM.length - 1];
  let pick = { holeCount: 8, holeDiameterCm: last };
  for (const dia of SECONDARY_DRILLS_CM) {
    const perRow = Math.max(4, Math.floor(len / (dia * HOLE_PITCH_FACTOR)));
    const count = Math.max(8, Math.round(target / (PI_C * (dia / 2) ** 2)));
    pick = { holeCount: Math.min(count, perRow * MAX_HOLE_ROWS), holeDiameterCm: dia };
    if (count <= perRow || dia === last) break;
  }
  return pick;
}

// Розкладка отворів для 3D і BOM (скільки рядів, який крок).
export function secondaryHolePattern(cfg) {
  if (isFrameBaffle(cfg)) {
    const { holes, frontLen } = baffleFrameLayout(cfg);
    return { count: holes.count, diaCm: holes.diaCm, rows: holes.rows, perRow: holes.perRow, tubeLenCm: frontLen, pitchCm: holes.pitchCm, areaCm2: holes.areaCm2 };
  }
  const diaCm = clamp(safeNum(cfg?.secondaryAir?.holeDiameterCm, 0.4), 0.25, 5);
  const count = clamp(Math.round(safeNum(cfg?.secondaryAir?.holeCount, 10)), 8, 240);
  const tubeLenCm = secondaryTubeLengthCm(cfg), spanCm = secondaryHoleSpanCm(cfg);
  const perRowMax = Math.max(4, Math.floor(spanCm / (diaCm * HOLE_PITCH_FACTOR)));
  const rows = Math.min(MAX_HOLE_ROWS, Math.max(1, Math.ceil(count / perRowMax)));
  const perRow = Math.ceil(count / rows), pitchCm = spanCm / Math.max(1, perRow);
  return {
    count, diaCm, rows, perRow, tubeLenCm, pitchCm,
    firstCm: (tubeLenCm - (perRow - 1) * pitchCm) / 2, // від кінця труби до першого отвору
    areaCm2: PI_C * (diaCm / 2) ** 2 * count,
  };
}

// ---------------------------------------------------------------------------
// НИЖНІЙ ВХІД SECONDARY — канал під днищем (варіант «канал», не лоток)
// ---------------------------------------------------------------------------
// Ніжки лишаються привареними до 5-мм ДНИЩА: канал проходить МІЖ ними, а не
// під ними. Суцільний лоток на весь слід печі відкинуто свідомо — ніжка,
// приварена до 2-мм листа лотка, дає під ~780 Н (маса печі /4) згинні
// ~170–290 МПа в листі, тобто межу текучості S235 ще до нагріву й динаміки.
// Канал: поздовжній профіль по осі печі від передньої щілини назад +
// поперечний колектор уздовж задньої кромки, з якого повітря йде крізь два
// отвори в днищі в наявні стояки і далі в наявну поперечну трубу під бафлем.
// ПІДІГРІВ у каналі (оцінка +20…90 °C) НЕ моделюється: нових коефіцієнтів
// для нього немає, а на стелі combustionEff = 92 він лише підняв би втрати
// в трубі. Див. REPORT §7.
export const LEG_SIZE_CM = 5;   // профільна труба 50×50 (stove-builder + BOM)
export const LEG_INSET_CM = 6;  // центр ніжки від краю корпусу
// Механічний упор повзуна: нижче 20 % вторинне горіння задихається.
export const INTAKE_MIN_STOP_PCT = 20;
// Щілина = сталий множник від площі отворів. Мінімальної ширини НЕМАЄ
// навмисно: у попередній специфікації поріг 1.5 см давав співвідношення
// щілина/отвори 3.0 на compact і 1.5 на workshop, тобто однакові відсотки
// повзуна означали різне на різних печах. При 1.5× щілина коштує ~17 % витрати
// на повністю відкритому повзуні (послідовні опори ∝ 1/A²).
export const INTAKE_SLOT_RATIO = 1.5;

const rectOf = (cx, cz, sx, sz) => ({ x0: cx - sx / 2, x1: cx + sx / 2, z0: cz - sz / 2, z1: cz + sz / 2 });
const rectsOverlap = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.z0 < b.z1 && b.z0 < a.z1;
const rectInside = (outer, inner, tol = 0.01) =>
  inner.x0 >= outer.x0 - tol && inner.x1 <= outer.x1 + tol && inner.z0 >= outer.z0 - tol && inner.z1 <= outer.z1 + tol;

// Слід ніжок у плані (початок координат — центр печі, як у stove-builder).
export function legFootprints(cfg) {
  const w = +cfg?.dimensions?.widthCm || 70;
  const d = +cfg?.dimensions?.depthCm || 55;
  if (!(+cfg?.dimensions?.legHeightCm > 0)) return [];
  // Рама: труба під днищем іде просто під задніми стояками, тож задні ніжки зсунуто вперед на 5 мм від неї.
  const rearInset = isFrameBaffle(cfg) ? frameDuct(cfg).rearEdgeCm + frameDuct(cfg).T + 0.5 + LEG_SIZE_CM / 2 : LEG_INSET_CM;
  return [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([sx, sz]) =>
    rectOf(sx * (w / 2 - LEG_INSET_CM), sz * (d / 2 - (sz < 0 ? rearInset : LEG_INSET_CM)), LEG_SIZE_CM, LEG_SIZE_CM));
}

// Пластина бафля з вогнетривкою плитою на ній у перерізі збоку: ті самі розміри й положення, що в stove-builder.js.
// topYAt(z) - висота верхньої грані (плити, а без неї - самої пластини) від низу корпусу.
export function plateBaffleLayout(cfg, steelCm) {
  const h = +cfg.dimensions.heightCm, d = +cfg.dimensions.depthCm;
  const innerD = Math.max(10, d - steelCm * 2), gapCm = Math.min(+cfg.baffle.frontGapCm, innerD * 0.45), lenCm = Math.max(8, innerD - gapCm);
  const yCm = Math.max(steelCm * 4, Math.min(h - steelCm * 2, +cfg.baffle.heightCm)), zCm = -gapCm / 2;
  const refr = cfg.thermal?.baffleRefractoryThicknessCm, refrT = clamp(refr == null ? 3 : +refr, 0, 8);
  const a = (+cfg.baffle.angleDeg || 0) * Math.PI / 180;
  const midTopY = refrT > 0 ? yCm + steelCm / 2 + refrT / 2 + refrT / 2 / Math.cos(a) : yCm + steelCm / 2 / Math.cos(a);
  const riseCm = lenCm / 2 * Math.sin(a), underCm = steelCm / 2 * Math.cos(a);
  return {
    gapCm, lenCm, yCm, zCm, refrT, a, topYAt: (z) => midTopY - (z - zCm) * Math.tan(a),
    rearLowCm: yCm + riseCm - underCm, frontLowCm: yCm - riseCm - underCm, frontEndZ: zCm + lenCm / 2 * Math.cos(a), // нижні краї ззаду й спереду, передній кінець
  };
}

// Панелі корпусу в розмір різу (обидві конструкції), см. Дно й верх - на весь слід печі, бокові стінки стоять між ними, а задня
// й передня - ще й між боковими: так складений корпус виходить рівно w×d×h, а всередині лишаються ті w - 2s і d - 2s, на які
// пораховано бафль, полицю й футерування. У 3D панелі намальовано на повний розмір, із перекриттям у кутах.
// shellLipCm: дно й верх ширші за стінки з кожного боку, а боковини довші спереду й ззаду - на цей уступ лягає зовнішній кутовий
// шов (як на аркуші 6 прототипу). Габарит печі w×d рахується по стінках.
// shellLipCm - у production.js. Уступ не вужчий за катет шва (a·√2): лист до 4 мм - шов a2 на уступі 3 мм, як на аркушах прототипу; товщий - 5, 6 або 8 мм.
export { shellLipCm, shellWeldA };
export function bodyPanels(cfg, steelCm) {
  const w = +cfg.dimensions.widthCm, d = +cfg.dimensions.depthCm, h = +cfg.dimensions.heightCm, s = steelCm, o = doorOpening(cfg, s), min = 0.5;
  const innerW = w - 2 * s, wallH = h - 2 * s, lip = 2 * shellLipCm(s);
  return {
    plate: { w: w + lip, h: d + lip }, side: { w: d + lip, h: wallH }, rear: { w: innerW, h: wallH },
    frontSide: { w: Math.max(min, o.sideW - s), h: Math.max(min, o.openingTop - s) },
    under: { w: o.openingW, h: Math.max(min, o.openingBottom - s) }, over: { w: innerW, h: Math.max(min, h - s - o.openingTop) },
  };
}

// Комір - короткий патрубок зі сталі 3 мм, у який вставляють трубу димоходу: люфт 2 мм, посадка не менше 50 мм. dia - Ø труби.
export const COLLAR_H_CM = 6;
export function flueCollarLayout(dia) {
  const idCm = dia + 0.2, odCm = idCm + 0.6;
  return { idCm, odCm, devCm: Math.PI * (idCm + 0.3), hCm: COLLAR_H_CM, holeCm: odCm + 0.1 };
}

// Задній тепловий екран: лист, що починається за 2 см від низу корпусу. Навпроти люка чистки - виріз; коли люк виходить на
// край екрана, екран закінчується під ним. Із заднім виходом екран закінчується під коміром.
export const SHIELD_Y0_CM = 2, SHIELD_HATCH_R_CM = 4.6, SHIELD_POSTS = 4;
export const sideShieldHCm = (cfg) => Math.min(cfg.dimensions.heightCm - 4, cfg.dimensions.heightCm * 0.78);
export function rearShieldLayout(cfg, steelCm) {
  const w = +cfg.dimensions.widthCm, full = sideShieldHCm(cfg), rl = rearOutletLayout(cfg);
  if (cfg.chimney?.outlet === 'rear') return { wCm: w - 4, hCm: Math.max(6, Math.min(full, rl.yCm - rl.collarR - 6)), hatchYCm: null };
  const hatch = cleanoutPortLayout(cfg, steelCm), top = SHIELD_Y0_CM + full;
  if (!hatch || hatch.yCm - SHIELD_HATCH_R_CM >= top) return { wCm: w - 4, hCm: full, hatchYCm: null };
  if (hatch.yCm + SHIELD_HATCH_R_CM + 1 <= top) return { wCm: w - 4, hCm: full, hatchYCm: hatch.yCm - SHIELD_Y0_CM };
  return { wCm: w - 4, hCm: Math.max(6, hatch.yCm - SHIELD_HATCH_R_CM - 1 - SHIELD_Y0_CM), hatchYCm: null };
}

// Димова полиця й перепускна стінка (стара конструкція): полиця йде від передньої стінки назад і впирається в стінку, яка звисає
// перед трубою; гази проходять під нею. Просвіт
// під стінкою не вужчий за переріз труби, інакше в найменших печах вона душила б тягу. null - рама з труби.
export const SMOKE_WALL_MIN_H_CM = 2;
export function gasPathLayout(cfg, steelCm) {
  if (isFrameBaffle(cfg)) return null;
  const w = +cfg.dimensions.widthCm, d = +cfg.dimensions.depthCm, dia = +cfg.chimney.diameterCm, collarR = dia / 2 * 1.08;
  const innerW = Math.max(10, w - steelCm * 2), chimZ = flueAxisZ(cfg), top = plateBaffleLayout(cfg, steelCm), shelfY = smokeHoodY(cfg, steelCm);
  const wallZ = chimZ + collarR + steelCm, needCm = Math.PI * dia ** 2 / 4 / innerW;
  const wallHCm = Math.max(SMOKE_WALL_MIN_H_CM, Math.min((shelfY - top.yCm) * 0.55, shelfY - top.topYAt(wallZ) - needCm));
  return { innerW, shelfY, shelfDCm: Math.max(1, d / 2 - steelCm - wallZ - steelCm / 2), wallHCm, wallZ, passCm: shelfY - wallHCm - top.topYAt(wallZ), needCm };
}

// Верхній вихід у стінний димохід: підйом над верхом печі й горизонталь назад, між осями труб. Єдине джерело для 3D, BOM і креслення.
export const wallFlueLayout = (cfg) => ({ riseCm: Math.min(cfg.chimney.heightCm * 0.5, 40), runCm: cfg.dimensions.depthCm / 2 + flueAxisZ(cfg) + rearOutletLayout(cfg).connectorCm });

// Третинна труба й каталітичний стільник (опції; null - вимкнено). Єдине джерело для 3D, BOM і креслення.
export function tertiaryLayout(cfg, steelCm) {
  if (!cfg.combustion?.tertiary?.enabled) return null;
  const zCm = -Math.max(10, +cfg.dimensions.depthCm - steelCm * 2) * 0.3, top = isFrameBaffle(cfg) ? baffleFrameLayout(cfg) : plateBaffleLayout(cfg, steelCm);
  return { zCm, yCm: Math.min(+cfg.dimensions.heightCm - steelCm * 3, top.topYAt(zCm) + 1.5), rCm: 0.8, lenCm: Math.max(14, Math.max(10, +cfg.dimensions.widthCm - steelCm * 2) * 0.8) };
}
// upright: у заднього виходу стільник стоїть вертикально, впритул до коміра; інакше лежить під внутрішньою трубою (рама - під кришкою).
export function catalystLayout(cfg, steelCm) {
  if (!cfg.combustion?.catalyst?.enabled) return null;
  const rCm = +cfg.chimney.diameterCm / 2, tCm = 2.5;
  if (cfg.chimney?.outlet === 'rear') return { upright: true, rCm, tCm, yCm: rearOutletLayout(cfg).yCm, zCm: -cfg.dimensions.depthCm / 2 + steelCm + 2.5 };
  const bell = flueBellLayout(cfg, steelCm);
  return { upright: false, rCm, tCm, yCm: bell ? bell.bottomCm - CATALYST_DROP_CM + tCm / 2 : cfg.dimensions.heightCm - steelCm - 0.3 - tCm / 2, zCm: flueAxisZ(cfg) };
}

// Люк чистки в задній панелі: центр по висоті й радіуси отвору та кришки (см), одразу НАД плитою бафля - там, де осідають
// сажа й попіл. Нижче бафля він був би за шамотом і нічого не чистив би.
// Єдине джерело для 3D (stove-builder.js) і розкладки DXF (bom.js). steelCm
// передає викликач (у 3D лист додатково обмежений габаритами).
// null: задній вихід (верх бафля чистять крізь сам вихід, знявши патрубок), замало місця під кришкою або рама з труби
// (піч стоїть біля стіни, а половинки бафля виймаються крізь дверцята).
export const CLEANOUT_R_CM = 3.4, CLEANOUT_CAP_R_CM = 4.1;
export function cleanoutPortLayout(cfg, steelCm) {
  if (isFrameBaffle(cfg) || cfg.chimney?.outlet === 'rear') return null;
  const h = +cfg.dimensions.heightCm, d = +cfg.dimensions.depthCm;
  const yCm = plateBaffleLayout(cfg, steelCm).topYAt(-d / 2 + steelCm) + 0.3 + CLEANOUT_CAP_R_CM;
  // tubeZ, capZ - де по глибині стоять трубка люка й кришка (мінус - за піччю).
  return yCm + CLEANOUT_CAP_R_CM + 0.3 <= h - steelCm ? { yCm, rCm: CLEANOUT_R_CM, capRCm: CLEANOUT_CAP_R_CM, tubeZ: [-d / 2 - 1.1, -d / 2 + 0.5], capZ: [-d / 2 - 1.95, -d / 2 - 1.05] } : null;
}

// Внутрішня димова труба (flue bell) під кришкою, лише у верхнього виходу. Її нижній край стоїть над плитою бафля не нижче,
// ніж на половину діаметра труби: гази заходять у неї знизу з усіх боків, тож менший просвіт душив би тягу, а труба, що
// впирається в плиту, закрила б димохід. Каталітичний стільник висить під трубою, тому додає свою висоту. null: труби немає
// (задній вихід, рама з труби або замало місця - тоді димохід починається від кришки).
export const FLUE_BELL_MIN_H_CM = 3, CATALYST_DROP_CM = 3.3;
export function flueBellLayout(cfg, steelCm) {
  if (isFrameBaffle(cfg) || cfg.chimney?.outlet === 'rear') return null;
  const h = +cfg.dimensions.heightCm, dia = +cfg.chimney.diameterCm, rCm = flueCollarLayout(dia).odCm / 2, z = flueAxisZ(cfg), top = plateBaffleLayout(cfg, steelCm);
  const boardY = Math.max(top.topYAt(z - rCm), top.topYAt(z + rCm));
  const bottomCm = Math.max(h * 0.55, boardY + dia / 2 + (cfg.combustion?.catalyst?.enabled ? CATALYST_DROP_CM : 0)), hCm = h - steelCm - bottomCm;
  return hCm >= FLUE_BELL_MIN_H_CM ? { bottomCm, hCm, rCm, gapCm: bottomCm - boardY } : null;
}

// Два овальні отвори primary в передній панелі під дверима (см): висота центра
// від низу панелі, розміри овала, зсув від осі, а також розмір ковзної заслінки
// над ними (gateWCm x gateHCm). Єдине джерело для 3D, BOM і DXF: рядок BOM
// «Primary — 2 овальні отвори + заслінка» має розмір саме цієї заслінки.
//
// Заслінка - ОДНА пластина на обидва овали, 3 мм, рухається ВГОРУ. Вужча пластина з горизонтальним ходом не могла
// закрити два отвори разом (щонайменше половина припливу завжди лишалась відкритою). Відкривання вгору обрано
// навмисно: якщо фіксатор ослабне, вага опускає пластину на НИЖНІЙ УПОР (положення «закрито»), а не розганяє піч.
// Без упора пластина випала б із напрямних і відкрила отвори, тому упор - обовʼязкова деталь.
export const PRIMARY_GATE_OVERLAP_CM = 0.6; // нахлест пластини на край отвору з кожного боку
export const AIR_PLATE_T_CM = 0.3;          // товщина повітряних заслінок і козирка air-wash
export const PRIMARY_GUIDE_TAIL_CM = 0.5;   // виступ напрямних нижче закритої пластини
export const PRIMARY_STOP_H_CM = 1.0;       // нижній упор: висота смуги
export const PRIMARY_STOP_T_CM = 0.4;       // нижній упор: товщина (як прокладка напрямних)
export const AIR_WASH_SLOT_H_CM = 2.0;      // висота вхідної щілини над дверцятами (рішення власника: 2 см досить навіть для великого скла)
export const AIR_WASH_SLOT_SIDE_CM = 1.0;   // щілина ширша за скло на стільки з кожного боку
export const AIR_WASH_HOOD_SIDE_CM = 1.5;   // козирок ширший за щілину на стільки з кожного боку (боковинки - всередині профілю по краях)
export const AIR_WASH_WALL_GAP_CM = 0.2;    // найменший зазор між краєм козирка й боковиною печі
export const AIR_WASH_HOOD_OUT_CM = 2.5;    // виступ козирка від внутрішньої грані передньої панелі, зовні (рішення власника)
export const AIR_WASH_HOOD_DROP_CM = 1.0;   // стінка козирка закінчується на стільки нижче нижнього краю щілини
export const AIR_WASH_HOOD_RISE_CM = 0.8;   // внутрішня грань полиці козирка над центром осі (над кільцями Ø12 лишається 2 мм)
export const AIR_WASH_BEND_R_CM = 0.3;      // внутрішній радіус згину козирка (для розгортки)
export const AIR_WASH_BEND_K = 0.44;        // коефіцієнт нейтральної лінії (K) при згині; перевірити під свій листогиб
export const AIR_WASH_RIB_H_CM = 0.5;       // ребро жорсткості довгої заслінки (лише в нотатці BOM): найбільша висота
export const AIR_WASH_COLLAR_W_CM = 0.6;    // упорне кільце на осі (покупне, прихоплене до осі): ширина
export const AIR_WASH_COLLAR_OD_CM = 1.2;   // зовнішній діаметр; отвір = AIR_WASH_ROD_D_CM
export const AIR_WASH_COLLAR_PLAY_CM = 0.05; // осьовий люфт між кільцем і боковинкою козирка (з кожного боку)
export const AIR_WASH_ROD_D_CM = 0.8;       // вісь заслінки air-wash (пруток)
export const AIR_WASH_ROD_BACK_CM = 0.7;    // вісь за внутрішньою гранню передньої панелі
export const HEAT_SHIELD_OFFSET_CM = 3.2;   // тепловий екран: відстань від стінки печі до середини листа

// Дверцята з труби стоять низько, тож отвори під ними - довгі щілини одразу над подом із заокругленими кінцями (round true).
export function primaryOvalLayout(cfg, steelCm) {
  const { openingW, openingBottom } = doorOpening(cfg, steelCm);
  const low = isTubeDoor(cfg) ? tubeDoorAirSlots(cfg) : null;
  const wantY = low ? low.yCm : clamp(openingBottom * 0.45, steelCm * 3, 20);
  const ovalWCm = low ? openingW * TUBE_DOOR.slotWShare : clamp(openingW * 0.26, 4, 12);
  const ovalHCm = low ? low.hCm : clamp(wantY * 0.5, 1.6, 3.0);
  const xCm = openingW * (low ? TUBE_DOOR.slotXShare : 0.2);
  const overlapCm = PRIMARY_GATE_OVERLAP_CM;
  // Плита засувки нижнього входу заходить на передню стінку знизу: нижній упор заслінки стоїть над нею (низькі корпуси).
  const plateUpCm = low ? 0 : intakeSlideLayout(bottomIntakeGeometry(cfg))?.upCm || 0;
  const yCm = plateUpCm > 0 ? Math.max(wantY, plateUpCm + 0.2 + PRIMARY_STOP_H_CM + (ovalHCm + 2 * overlapCm) / 2) : wantY;
  return {
    round: Boolean(low), yCm, ovalWCm, ovalHCm, xCm, openingW, openingBottom, overlapCm,
    gateWCm: 2 * xCm + ovalWCm + 2 * overlapCm, gateHCm: ovalHCm + 2 * overlapCm, gateTCm: AIR_PLATE_T_CM,
    travelCm: ovalHCm + overlapCm,
    // Нижній упор під закритою пластиною, між прокладками напрямних.
    stopWCm: 2 * xCm + ovalWCm + 2 * overlapCm + 0.2, stopHCm: PRIMARY_STOP_H_CM, stopTCm: PRIMARY_STOP_T_CM,
    stopYCm: yCm - (ovalHCm + 2 * overlapCm) / 2 - PRIMARY_STOP_H_CM / 2,
    // Напрямні: від 5 мм нижче закритої пластини до верхнього краю відкритої (вище не виступають: там рама дверцят). guideXCm - середина накладки.
    guideWCm: 1.5, guideXCm: xCm + ovalWCm / 2 + overlapCm + 0.25,
    guideHCm: (ovalHCm + 2 * overlapCm) + (ovalHCm + overlapCm) + PRIMARY_GUIDE_TAIL_CM,
    guideYCm: yCm + (ovalHCm + overlapCm - PRIMARY_GUIDE_TAIL_CM) / 2,
  };
}

// Місце від верху напрямних відкритої заслінки до низу дверцят (планки). Менше нуля - напрямні заходять під раму й шнур дверцят.
export function primaryGateRoomCm(cfg, steelCm) {
  const o = primaryOvalLayout(cfg, steelCm);
  return o.openingBottom - DOOR_OVERLAP_CM - (o.guideYCm + o.guideHCm / 2);
}

// Підйом заслінки над положенням «закрито»: 0 % - лежить на отворах із нахлестом; інакше нахлест вибрано і
// відкрита ВИСОТА отвору дорівнює openPct від його висоти (площа еліпса при цьому близька до того самого відсотка).
export function primaryGateLiftCm(layout, openPct) {
  const pct = clamp(safeNum(openPct, 0), 0, 100);
  return pct > 0 ? layout.overlapCm + layout.ovalHCm * (pct / 100) : 0;
}

// Поперечна труба вторинного повітря (нержавійка, стінка 1,5 мм, купується готовою). Повітря заходить у неї з обох кінців, тож
// діаметр - найменший із ряду, за якого два просвіти разом на 15 % більші за площу її отворів.
export const SECONDARY_TUBE_WALL_CM = 0.15, SECONDARY_TUBES_CM = [3.2, 3.8, 4.5, 5.1];
export function secondaryTubeOdCm(cfg) {
  const need = 1.15 * secondaryHolePattern(cfg).areaCm2;
  return SECONDARY_TUBES_CM.find((od) => 2 * PI_C * ((od - 2 * SECONDARY_TUBE_WALL_CM) / 2) ** 2 >= need) || SECONDARY_TUBES_CM[SECONDARY_TUBES_CM.length - 1];
}

// Задні підігрівальні стояки й перемички від них до поперечної труби: ті самі у 3D і в BOM. Стояк стоїть на днищі над своїм
// вікном і доходить до верху перемички; перемичка йде вздовж бокової стінки вперед, а кінець труби входить в отвір у її
// внутрішній грані. Довжину задає місце труби під бафлем, тож preheatLengthCm (число для розрахунку підігріву) її не змінює.
export function secondaryRiserLayout(cfg) {
  const w = +cfg.dimensions.widthCm, d = +cfg.dimensions.depthCm, h = +cfg.dimensions.heightCm;
  const steelT = Math.min(cfg.materials.steelThicknessMm / 10, w / 6, d / 6, h / 8);
  const baffleY = Math.max(steelT * 4, Math.min(h - steelT * 2, cfg.baffle.heightCm));
  const chW = clamp(safeNum(cfg.secondaryAir.channelWidthCm, 5), 2, 12), chD = clamp(safeNum(cfg.secondaryAir.channelDepthCm, 4), 2, 10);
  // Перемичка вища за стояк, коли труба з отворами товста: отвір під неї має влізти в грань між двома стінками по 3 мм.
  const odCm = secondaryTubeOdCm(cfg), armH = Math.max(chD, [4, 5, 6, 8].find((v) => v >= odCm + 0.8) ?? Math.ceil(odCm + 0.8));
  // Стояк стоїть під заднім, найнижчим краєм похилої пластини: 8 мм над ним (із заглушкою 3 мм) лишаються й там.
  const B = plateBaffleLayout(cfg, steelT), drop = B.lenCm / 2 * Math.abs(Math.sin(B.a));
  const secTubeY = Math.max(18, baffleY - Math.max(clamp(baffleY * 0.12, 3, 6), armH / 2 + steelT / 2 + 0.8 + drop));
  const innerD = Math.max(10, d - steelT * 2), g = bottomIntakeGeometry(cfg), y0 = steelT, zRear = -innerD / 2;
  const tubeZ = -innerD * 0.08, armZ0 = zRear + chD, armZ1 = tubeZ + odCm / 2 + 0.8;
  return {
    secTubeY, y0, lenCm: Math.max(10, secTubeY + armH / 2 - y0), chW, chD, wallT: 0.3, x: g.riserX, z: g.riserZ, tubeZ, odCm,
    arm: { lenCm: Math.max(1, armZ1 - armZ0), hCm: armH, z0: armZ0, z1: armZ1, yCm: secTubeY },
  };
}

// Футерування старої конструкції: ті самі деталі, що й у рами (frameLiningLayout), у тій самій формі. Стояки стоять на днищі в
// задніх кутах, тож усе, крім задньої ізоляції, починається перед ними, а вона стоїть між ними. Верх - під кутниками бафля.
// notch - виріз у верхньому задньому куті бокових плит: там проходить перемичка від стояка до труби.
export function plateLiningLayout(cfg) {
  const w = +cfg.dimensions.widthCm, d = +cfg.dimensions.depthCm, h = +cfg.dimensions.heightCm;
  const s = Math.min(cfg.materials.steelThicknessMm / 10, w / 6, d / 6, h / 8), brickT = Math.min(cfg.materials.firebrickThicknessCm, 12);
  const ins = cfg.thermal?.insulationThicknessCm, insT = clamp(ins == null ? 3 : +ins, 0, 8), gap = BAFFLE_FRAME.liningGapCm;
  const innerW = Math.max(10, w - 2 * s), innerD = Math.max(10, d - 2 * s), zR = -innerD / 2, R = secondaryRiserLayout(cfg), B = plateBaffleLayout(cfg, s);
  const angle = baffleAngleSizeCm(cfg), angleLen = clamp(innerD * 0.5, 6, 24), linerT = insT + brickT;
  // Під кутником і під найнижчим краєм похилої пластини (він далі за кінець кутника): бафль лежить на кутниках, а не на футеруванні.
  const tilt = Math.abs(Math.sin(B.a)), underB = B.yCm - s / 2 - Math.max(angle.tCm + angleLen / 2 * tilt + 0.1, B.lenCm / 2 * tilt + 0.2);
  const linerTopY = Math.max(s + linerT + 8, Math.min(h - 2 * s - insT, underB));
  const z0 = zR + Math.max(insT, R.chD + gap), front = innerD / 2, brickFront = front - Math.max(insT, 1.5); // щілина за порогом: крізь неї йде повітря до дров
  const brickW = Math.max(10, innerW - 2 * insT), brickD = Math.max(10, brickFront - z0), insD = Math.max(10, front - z0);
  const insH = linerTopY - s, brickH = Math.max(6, insH - linerT), brickY = s + linerT + brickH / 2, sideInsH = Math.max(6, insH - insT);
  const inBetween = Math.max(6, brickW - 2 * (brickT + gap)), notchH = linerTopY - (R.secTubeY - R.arm.hCm / 2 - gap);
  const rearNotchW = inBetween / 2 - (R.x - R.chW / 2 - gap); // на стільки задня цегла заходить під перемичку
  return {
    linerTopY,
    floorBrick: { w: brickW, d: brickD, t: brickT, x: 0, y: s + insT + brickT / 2, z: z0 + brickD / 2 },
    lip: { w: inBetween, d: brickT, t: brickT, x: 0, y: s + linerT + brickT / 2, z: brickFront - brickT / 2 },
    sideBrick: { w: brickD, h: brickH, t: brickT, x: innerW / 2 - insT - brickT / 2, y: brickY, z: z0 + brickD / 2 },
    rearBrick: { w: inBetween, h: brickH, t: brickT, x: 0, y: brickY, z: z0 + brickT / 2 },
    floorIns: insT > 0 ? { w: innerW, d: insD, t: insT, x: 0, y: s + insT / 2, z: z0 + insD / 2 } : null,
    sideIns: insT > 0 ? { w: insD, h: sideInsH, t: insT, x: innerW / 2 - insT / 2, y: s + insT + sideInsH / 2, z: z0 + insD / 2 } : null,
    rearIns: insT > 0 ? { w: Math.max(6, 2 * (R.x - R.chW / 2) - 1), h: insH, t: insT, x: 0, y: s + insH / 2, z: zR + insT / 2 } : null,
    notch: notchH > 0 ? { d: Math.min(brickD, R.arm.z1 + gap - z0), h: Math.min(brickH, notchH) } : null,
    rearNotch: notchH > 0 && rearNotchW > 0.05 ? { w: rearNotchW, h: Math.min(brickH, notchH) } : null,
  };
}

// Дрібні деталі дверцят зі смуги, см: шнур на корпусі, склокераміка зовні на рамі, її притиски й упори, підставки петель,
// зачіп засувки на передній стінці збоку від дверцят.
// Дрібні деталі - з листа 3 мм (як і решта дрібних), щоб не купувати заради них окремого листа.
// Засувка працює, як у дверцятах із труби: важіль із ручкою висить на осі, його кінець заходить за полицю скоби на стінці.
// Відчиняють, піднявши ручку вбік, до середини дверцят: кінець важеля йде вниз і виходить з-під полиці; до стояка йому лишено 10 мм.
export const STRIP_DOOR = {
  gapCm: 0.7, ropeCm: 1, glassTCm: 0.4, tapeCm: 0.15, clipW: 3, clipH: 2, clipT: 0.3, clipHoleCm: 0.6, clipPitchCm: 20,
  hingeRCm: 1.2, hingeLenCm: 6, padWCm: 1, mountTCm: 1.6, // кріплення 16 мм: важіль проходить над головками гвинтів притисків (7 + 3 + 5 мм)
  leverTCm: 0.6, leverHCm: 5, leverHoleXCm: 1.1, leverHoleYCm: 1.5, leverScrewCm: [1.4, 2.8], pivotDCm: 0.8, handleLenCm: 14, handleRCm: 1.1,
  hookTCm: 0.4, hookWCm: 3, hookInCm: 3.5, hookOverCm: 1.1, hookRoomCm: 1, hookLapCm: 0.8, hookPlayCm: 0.1, hookUpCm: 1, hookBendCm: 0.7,
};
export function stripDoorLayout(cfg, steelCm) {
  const D = STRIP_DOOR, o = doorOpening(cfg, steelCm), pane = doorGlassSize(cfg, steelCm), f = +cfg.door.frameThicknessCm, w = +cfg.dimensions.widthCm;
  // Притисків на планці парна кількість: посередині вільного боку стоїть засувка.
  const free = Math.max(1, Math.min(f, +cfg.door.glassInsetCm) - 0.2), perSide = 2 * Math.max(1, Math.ceil(pane.hCm / D.clipPitchCm / 2));
  // Від стінки назовні: рама, кріплення (підіймає важіль над склом і притисками), важіль, полиця скоби.
  const edge = o.doorW / 2, front = D.gapCm + f, mountX = edge - free / 2 - 0.1, leverQ = front + D.mountTCm, leverFront = leverQ + D.leverTCm;
  const hookIn = Math.min(D.hookInCm, w / 2 - steelCm - shellLipCm(steelCm) - edge - D.hookTCm), leverW = D.leverHoleXCm + (edge - mountX) + hookIn - D.hookRoomCm;
  const hookOut = leverFront + D.hookPlayCm + D.hookTCm, lip = hookIn + D.hookTCm - Math.min(D.hookOverCm, hookIn - D.hookRoomCm - D.hookLapCm);
  return {
    ...o, pane, gapCm: D.gapCm, frontQ: front, // зовнішня грань рами від передньої стінки
    glassQ: front + D.tapeCm + D.glassTCm / 2, ropeCm: Math.ceil((2 * (o.openingW + o.openingH) + 4.8) * 1.03),
    clips: 2 * perSide, tapeCm: Math.ceil(2 * (pane.wCm + pane.hCm) + 2 * perSide * D.clipW + 4),
    // Петля стоїть збоку від рами й торкається її переднього ребра; підставка тримає на передній стінці нижню половину, верхня - на рамі.
    hinge: { x: edge + D.hingeRCm, q: front }, pad: { h: D.hingeLenCm / 2, w: D.padWCm, d: front - D.hingeRCm },
    mount: { w: free, h: f + 1.6, t: D.mountTCm, x: mountX },
    lever: { w: leverW, h: D.leverHCm, t: D.leverTCm, holeX: D.leverHoleXCm, holeY: D.leverHoleYCm, screws: D.leverScrewCm, x: mountX - D.leverHoleXCm + leverW / 2, y: D.leverHoleYCm - D.leverHCm / 2, q: leverQ + D.leverTCm / 2 },
    handle: { x: mountX, y: -D.leverScrewCm[0] + 0.4 - D.handleLenCm / 2, q: leverFront + D.handleRCm + 0.1, lenCm: D.handleLenCm, rCm: D.handleRCm },
    catch: { w: D.hookWCm, t: D.hookTCm, in: hookIn, x: edge + hookIn + D.hookTCm / 2, y: D.hookUpCm, out: hookOut, lip, blank: hookOut + lip - D.hookBendCm },
  };
}

// Висота димової полиці - одна формула для 3D, BOM і перевірки, що козирок air-wash під нею вміщується.
// Рама з труби: полиці немає (null), гази обходить сам нахилений бафль.
export function smokeHoodY(cfg, steelCm) {
  if (isFrameBaffle(cfg)) return null;
  const h = +cfg.dimensions.heightCm;
  const baffleY = Math.max(steelCm * 4, Math.min(h - steelCm * 2, cfg.baffle.heightCm));
  return Math.min(h - steelCm * 2, Math.max(baffleY + steelCm * 6, h * 0.82));
}

// Air-wash: довга щілина в передній панелі над дверцятами; за нею всередині топки поворотна заслінка, приварена верхнім
// краєм до осі (вісь проходить крізь боковинки козирка й обидві боковини печі, ручка праворуч). Над заслінкою - козирок
// (рішення власника): одна гнута Г-подібна деталь - горизонтальна полиця від панелі вглиб топки й стінка вниз, що
// закінчується на AIR_WASH_HOOD_DROP_CM нижче щілини; нижньої губи немає. Боковинки з отвором під вісь - усередині
// профілю. Закрита заслінка звисає й перекриває щілину; поворот осі відводить її назад, доки дальній кут не впреться
// в стінку козирка (окремого упора немає): це flapMaxDeg, тобто 100 % повзунка. Між торцями заслінки й боковинками на
// осі стоять два упорні кільця. Щілина ширша за скло (AIR_WASH_SLOT_SIDE_CM з боку), а коли козирок не вміщується між
// боковинами печі, щілину обрізано. airWash.slotWidthPct на деталі НЕ впливає (лишився тільки в розрахунку фізики).
// Переріз козирка, щілини й заслінки сталий: не залежить ні від режиму горіння, ні від розміру печі. Дверцята без скла: null.
export function airWashLayout(cfg, steelCm) {
  if (!hasDoorGlass(cfg)) return null;
  const w = +cfg.dimensions.widthCm, h = +cfg.dimensions.heightCm, d = +cfg.dimensions.depthCm;
  const { openingTop } = doorOpening(cfg, steelCm);
  // Щілина мусить бути вище дверцят (вони перекривають отвір на DOOR_OVERLAP_CM) із запасом 8 мм.
  const fitW = w - steelCm * 2 - AIR_WASH_WALL_GAP_CM * 2 - AIR_WASH_HOOD_SIDE_CM * 2; // найширша щілина, з якою козирок входить у топку
  const slotSideCm = AIR_WASH_SLOT_SIDE_CM + (isTubeDoor(cfg) ? TUBE_DOOR.slotSideCm : 0);
  const slotWCm = Math.min(doorGlassSize(cfg, steelCm).wCm + slotSideCm * 2, fitW);
  const slotHCm = AIR_WASH_SLOT_H_CM;
  const slotBottomY = openingTop + DOOR_OVERLAP_CM + 0.8;
  const slotYCm = slotBottomY + slotHCm / 2;
  const rodDCm = AIR_WASH_ROD_D_CM, rodBackCm = AIR_WASH_ROD_BACK_CM;
  const rodYCm = slotBottomY + slotHCm + 0.5;
  const flapHCm = rodYCm - (slotBottomY - 0.4);              // перекриває щілину на 4 мм знизу
  const wallTCm = AIR_PLATE_T_CM;
  // Козирок у перерізі збоку, відлік від внутрішньої грані панелі: полиця виступає на hoodOutCm, стінка стоїть на її кінці.
  const hoodOutCm = AIR_WASH_HOOD_OUT_CM;
  const hoodInnerDCm = hoodOutCm - wallTCm;                  // до внутрішньої грані стінки
  const hoodBottomY = slotBottomY - AIR_WASH_HOOD_DROP_CM;
  const hoodInnerTopY = rodYCm + AIR_WASH_HOOD_RISE_CM;      // нижня грань полиці
  const hoodTopY = hoodInnerTopY + wallTCm;
  // Заслінка стоїть перед віссю (z від rodD/2 до rodD/2 + wallT у бік панелі), тож найдалі вглиб топки сягає її нижній
  // край з боку топки: rodBack + flapH·sin(a) - (rodD/2)·cos(a). Найбільший кут - коли це дорівнює глибині до стінки.
  const flapNearCm = rodDCm / 2;
  const maxRad = Math.atan2(flapNearCm, flapHCm) + Math.asin((hoodInnerDCm - rodBackCm) / Math.hypot(flapHCm, flapNearCm));
  // Ребро жорсткості заввишки AIR_WASH_RIB_H_CM на грані з боку топки не заважає найбільшому куту, лише коли воно
  // не нижче за ribFromEdgeCm від нижнього краю заслінки.
  const ribReachCm = (hoodInnerDCm - rodBackCm + (flapNearCm - AIR_WASH_RIB_H_CM) * Math.cos(maxRad)) / Math.sin(maxRad);
  // Розгортка: одна деталь з одним згином 90° (внутрішній радіус AIR_WASH_BEND_R_CM, нейтральна лінія K = AIR_WASH_BEND_K).
  const setbackCm = AIR_WASH_BEND_R_CM + wallTCm;                                      // зовнішнє відступання (tan 45° = 1)
  const bendArcCm = (Math.PI / 2) * (AIR_WASH_BEND_R_CM + AIR_WASH_BEND_K * wallTCm);  // довжина нейтральної лінії в згині
  const hoodWCm = slotWCm + AIR_WASH_HOOD_SIDE_CM * 2;
  const handleXCm = w / 2 + (cfg.visibility?.shields ? HEAT_SHIELD_OFFSET_CM + 1.8 : 1.6);
  return {
    wallTCm,
    hoodWCm,                                   // ширина козирка (полиці й стінки)
    hoodOutCm, hoodInnerDCm, hoodBottomY, hoodInnerTopY, hoodTopY,
    hoodFlatCm: hoodOutCm + (hoodTopY - hoodBottomY) - (2 * setbackCm - bendArcCm), // розгортка (висота заготовки)
    hoodBendCm: hoodOutCm - setbackCm + bendArcCm / 2,                              // лінія згину від краю біля панелі
    sideWCm: hoodInnerDCm, sideHCm: hoodInnerTopY - hoodBottomY,                    // боковинки всередині профілю
    slotWCm, slotHCm, slotYCm, slotBottomY,
    rodYCm, rodDCm, rodBackCm, holeRCm: rodDCm / 2 + 0.1,
    // Ручка на правому кінці осі. З тепловими екранами вісь подовжено, щоб ручка стояла ЗОВНІ правого екрана:
    // інакше вона затиснута між боковиною й екраном. Лівий кінець виступає на 2 см.
    handleXCm, rodLenCm: w / 2 + 2 + handleXCm + 0.4, rodCenterXCm: (handleXCm + 0.4 - (w / 2 + 2)) / 2,
    flapWCm: slotWCm + 1, flapHCm,                             // перекриває щілину на 5 мм з боків і 4 мм знизу
    flapMaxDeg: maxRad * 180 / Math.PI,                        // кут заслінки при 100 %: дальній кут торкається стінки
    ribFromEdgeCm: flapHCm - ribReachCm,
    // Упорні кільця: біля боковинок козирка (люфт AIR_WASH_COLLAR_PLAY_CM), x - центр правого кільця.
    collarXCm: hoodWCm / 2 - wallTCm - AIR_WASH_COLLAR_PLAY_CM - AIR_WASH_COLLAR_W_CM / 2,
    collarWCm: AIR_WASH_COLLAR_W_CM, collarODCm: AIR_WASH_COLLAR_OD_CM, collarPlayCm: AIR_WASH_COLLAR_PLAY_CM,
    // false - над дверцятами замало місця: козирок заходить у димову полицю (дотик, перетин до 0,2 мм, - як із бафлем).
    // З рамою полиці немає: межа - сама кришка.
    underShelf: hoodTopY <= (isFrameBaffle(cfg) ? h - steelCm : smokeHoodY(cfg, steelCm) - steelCm / 2) + 0.02,
    aboveDoorOk: h - slotBottomY - slotHCm >= 1,
    // false - з низькими дверцятами козирок опускається на бафль або плиту над ним.
    clearOfBaffle: !hoodHitsBaffle(cfg, steelCm, hoodBottomY, hoodTopY, d / 2 - steelCm - hoodOutCm),
  };
}

// Чи перетинає козирок air-wash (від yBottom до yTop, від zBack до передньої панелі) бафль або вогнетривку плиту над ним.
// Переріз збоку: козирок із боковинками - прямокутник, бафль і плита - нахилені смуги тих самих розмірів і положень,
// що в stove-builder.js. Дотик (перетин до 0,2 мм) колізією не вважається.
function hoodHitsBaffle(cfg, steelCm, yBottom, yTop, zBack) {
  const d = +cfg.dimensions.depthCm, { yCm: baffleY, refrT, a, gapCm: gap, lenCm } = plateBaffleLayout(cfg, steelCm);
  const halfL = lenCm / 2, c = Math.cos(a), s = Math.sin(a);
  const box = [[yBottom, zBack], [yBottom, d / 2 - steelCm], [yTop, zBack], [yTop, d / 2 - steelCm]];
  const axes = [[1, 0], [0, 1], [c, s], [-s, c]];
  const span = (pts, [ay, az]) => { const p = pts.map(([y, z]) => y * ay + z * az); return [Math.min(...p), Math.max(...p)]; };
  const hits = (strip) => axes.every((axis) => { const [a0, a1] = span(box, axis), [b0, b1] = span(strip, axis); return Math.min(a1, b1) - Math.max(a0, b0) > 0.02; });
  if (isFrameBaffle(cfg)) {
    // Рама: труби (уся довжина) і вільні половинки з цеглою, що стоять вище за труби.
    const L = baffleFrameLayout(cfg);
    const quad = (s0, s1, n0, n1) => [[s0, n0], [s1, n0], [s0, n1], [s1, n1]].map(([u, n]) => { const p = L.at(u, n); return [p.y, p.z]; });
    return [quad(0, L.SF, 0, L.T), quad(L.tray.s - L.tray.len / 2, L.tray.s + L.tray.len / 2, 0, L.topN)].some(hits);
  }
  const strips = [[baffleY, steelCm]];
  if (refrT > 0) strips.push([baffleY + steelCm / 2 + refrT / 2, refrT]);
  return strips.some(([cy, t]) => hits([[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([i, j]) => [cy + i * (t / 2) * c - j * halfL * s, -gap / 2 + i * (t / 2) * s + j * halfL * c])));
}

// Рама з труби: труба під днищем на 1 см ширша за трубу рами, поперечна - рівно під стояками.
function frameDuct(cfg) {
  const L = baffleFrameLayout(cfg), T = L.T + 1, d = +cfg.dimensions.depthCm;
  return { L, T, bore: T - 2 * L.wallT, rearEdgeCm: L.riserZ + d / 2 - T / 2 };
}
// Нижній вхід для рами: ті самі поля, що й у пластини, але канал - дві квадратні труби (поперечна під стояками й
// поздовжня до фасаду), а вікна в днищі - на просвіт стояка. Щілина спереду - просвіт поздовжньої труби без 4 мм зверху.
function frameIntakeGeometry(cfg) {
  const { L, T, bore, rearEdgeCm } = frameDuct(cfg);
  const w = +cfg.dimensions.widthCm, d = +cfg.dimensions.depthCm, steelT = L.zRear + d / 2;
  const legH = Math.max(0, safeNum(cfg?.dimensions?.legHeightCm, 0));
  const enabled = cfg?.secondaryAir?.bottomIntake !== false, buildable = enabled && legH >= T + 2;
  const on = (v) => (buildable ? v : 0);
  const slotW = on(bore), slotH = on(bore - 0.4), holesCm2 = L.holes.areaCm2;
  const windowsCm2 = on(2 * L.bore ** 2), armAreaCm2 = on(2 * bore ** 2), ductAreaCm2 = on(bore ** 2);
  const fixedPathCm2 = Math.min(armAreaCm2, ductAreaCm2, windowsCm2);
  const minPathCm2 = Math.min(slotW * slotH, fixedPathCm2);
  return {
    enabled, buildable, square: true, tubeT: T, tubeWallT: L.wallT, rearEdgeCm,
    ductW: on(T), ductH: on(T), ductD: on(T), ductLenCm: round1(on(d - rearEdgeCm - T + shellLipCm(steelT))), armSpanCm: round1(on(w - steelT * 2)),
    slotW: round1(slotW), slotH: round1(slotH), slotAreaCm2: round2(slotW * slotH), targetSlotCm2: round2(on(slotW * slotH)), holesCm2: round2(holesCm2),
    armAreaCm2: round2(armAreaCm2), ductAreaCm2: round2(ductAreaCm2), windowsCm2: round2(windowsCm2), risersCm2: round2(windowsCm2),
    fixedPathCm2: round2(fixedPathCm2), minPathCm2: round2(minPathCm2), choked: buildable && minPathCm2 + 0.01 < holesCm2,
    groundClearCm: round1(Math.max(0, legH - on(T))),
    riserX: L.riserX, riserZ: L.riserZ, holeW: L.bore, holeDepth: L.bore, holeZ: L.riserZ, armHalfW: w / 2 - steelT, steelT,
  };
}
// Повзун нижнього входу (обидві конструкції): плита зі зсунутою щілиною, дві напрямні й повзун, що ходить праворуч. Закритий
// повзун перекриває щілину на SLIDE_OVER_CM з кожного боку, тож перші 8 мм ходу вона ще закрита, а далі відкрито рівно
// стільки, скільки показує повзунок (shiftAt). Плита перекриває й торець каналу із запасом SLIDE_WELD_CM на шов.
// stopX - де на плиті, від її лівого краю, стоїть точка-упор: повзун, що вперся в неї, лишає INTAKE_MIN_STOP_PCT % щілини.
const SLIDE_OVER_CM = 0.8, SLIDE_MARGIN_CM = 0.4, SLIDE_PLAY_CM = 0.1, SLIDE_WELD_CM = 0.5;
export function intakeSlideLayout(intake) {
  if (!intake?.buildable) return null;
  const w = intake.slotW + 2 * SLIDE_OVER_CM, h = intake.slotH + 1, travel = intake.slotW + SLIDE_OVER_CM;
  const spacer = { w: 0.9, t: 0.4 }, cover = { w: 1.4, t: 0.3 };
  const slotX = Math.max(SLIDE_MARGIN_CM + w / 2, intake.ductW / 2 + SLIDE_WELD_CM), plateW = slotX + travel + w / 2 + SLIDE_MARGIN_CM;
  const guideH = h + 2 * (spacer.w + SLIDE_PLAY_CM), plateH = Math.max(guideH, intake.ductH + 2 * SLIDE_WELD_CM);
  const shiftAt = (share) => (share > 0 ? SLIDE_OVER_CM + share * intake.slotW : 0), minShare = INTAKE_MIN_STOP_PCT / 100;
  return {
    w, h, t: 0.3, travel, over: SLIDE_OVER_CM, plateW, plateH, plateT: 0.3, slotX, plateX: plateW / 2 - slotX, spacer, cover,
    spacerY: (guideH - spacer.w) / 2, coverY: (guideH - cover.w) / 2, guideInCm: (plateH - guideH) / 2, // напрямна від краю плити
    knobIn: 0.8, knobR: 0.25, upCm: plateH / 2 - intake.ductH / 2, // на стільки плита вища за низ днища
    shiftAt, stopX: slotX + shiftAt(minShare) - w / 2, minOpen: minShare * intake.slotW, strokeCm: (1 - minShare) * intake.slotW, // хід від упора до повного відкриття
  };
}
// Відношення щілини до отворів: у пластини сталий множник, у рами - з розмірів труб (потрібне фізиці).
export const intakeSlotRatio = (cfg) => {
  if (!isFrameBaffle(cfg)) return INTAKE_SLOT_RATIO;
  const { bore, L } = frameDuct(cfg);
  return bore * (bore - 0.4) / Math.max(0.1, L.holes.areaCm2);
};

// Єдине джерело геометрії нижнього входу для 3D, BOM, фізики й валідатора.
export function bottomIntakeGeometry(cfg) {
  if (isFrameBaffle(cfg)) return frameIntakeGeometry(cfg);
  const w = +cfg?.dimensions?.widthCm || 70;
  const d = +cfg?.dimensions?.depthCm || 55;
  const h = +cfg?.dimensions?.heightCm || 95;
  const legH = Math.max(0, safeNum(cfg?.dimensions?.legHeightCm, 0));
  const steelT = Math.min((+cfg?.materials?.steelThicknessMm || 5) / 10, w / 6, d / 6, h / 8);
  const chW = clamp(safeNum(cfg?.secondaryAir?.channelWidthCm, 5), 2, 12);
  const chD = clamp(safeNum(cfg?.secondaryAir?.channelDepthCm, 4), 2, 10);
  const manifoldH = clamp(safeNum(cfg?.secondaryAir?.manifoldHeightCm, 4), 2, 10);
  const enabled = cfg?.secondaryAir?.bottomIntake !== false;
  const holesCm2 = secondaryHolePattern(cfg).areaCm2;
  const targetSlotCm2 = holesCm2 * INTAKE_SLOT_RATIO;

  // Глибину поперечного колектора задає НІЖКА: він мусить пройти позаду неї.
  // 6 − 2.5 − 0.5 = 3.0 см вільної смуги вздовж задньої кромки.
  const ductD = Math.max(1, LEG_INSET_CM - LEG_SIZE_CM / 2 - 0.5);
  // Під днищем лишаємо ≥2 см просвіту до підлоги (тепловий зазор, чистка).
  const maxDuctH = Math.min(8, legH - 2);
  const buildable = enabled && maxDuctH >= 2.5 && ductD > steelT + 0.5 && w > 24;
  // Два плеча колектора мають разом пропустити щілину, тож висота профілю
  // рахується від потрібної площі, а не береться «на око».
  const ductH = buildable ? clamp(Math.max(manifoldH, targetSlotCm2 / (2 * ductD)), 2.5, maxDuctH) : 0;
  const slotH = buildable ? clamp(ductH - 1, 0.8, 2.5) : 0;
  const maxDuctW = Math.max(3, w - (LEG_INSET_CM + LEG_SIZE_CM / 2) * 2 - 1);
  const wantW = buildable ? Math.max(targetSlotCm2 / slotH + 2, targetSlotCm2 * 1.2 / ductH) : 0;
  const ductW = buildable ? clamp(wantW, 4, maxDuctW) : 0;
  // Щілина не ширша за передній торець каналу (по 1 см на борт).
  const slotW = buildable ? Math.max(0.5, Math.min(targetSlotCm2 / slotH, ductW - 2)) : 0;
  const slotAreaCm2 = buildable ? slotW * slotH : 0;
  const armAreaCm2 = buildable ? 2 * ductD * ductH : 0;
  const ductAreaCm2 = buildable ? ductW * ductH : 0;

  const innerD = Math.max(10, d - steelT * 2);
  const riserX = secondaryChannelX(cfg).x;
  const riserZ = -innerD / 2 + chD / 2;
  // Отвір у днищі під стояком — перетин сліду стояка й сліду колектора.
  // Саме тому колектор тиснеться до задньої кромки: слід ніжки починається
  // на 3.5 см від неї, а отвір закінчується на 3.0 см.
  // Передній край вікна - по внутрішній грані стінки колектора (2 мм): інакше виріз лишав би щілину повз повзун.
  const holeEnd = ductD - 0.2, holeDepth = Math.max(0, holeEnd - steelT);
  const holeZ = -d / 2 + (steelT + holeEnd) / 2;
  const holeW = Math.max(1, chW - 1);
  const armHalfW = riserX + chW / 2;
  // Вузьке місце шляху. Враховуємо ВСІ перерізи: щілину, канал, колектор,
  // два вікна в днищі під стояками і самі стояки. Якщо найвужчий менший за
  // отвори труби — потік задає канал, а не отвори, і «повзун керує вторинним
  // повітрям» перестає бути правдою.
  const windowsCm2 = buildable ? 2 * holeW * Math.max(0, holeDepth - 0.3) : 0; // 3 мм ззаду закриває стінка стояка
  const risersCm2 = buildable ? 2 * chW * chD : 0;
  const fixedPathCm2 = buildable ? Math.min(armAreaCm2, ductAreaCm2, windowsCm2, risersCm2) : 0;
  const minPathCm2 = buildable ? Math.min(slotAreaCm2, fixedPathCm2) : 0;

  return {
    enabled, buildable,
    ductW: round1(ductW), ductH: round1(ductH), ductD: round1(ductD),
    ductLenCm: round1(buildable ? d - ductD + shellLipCm(steelT) : 0),
    armSpanCm: round1(buildable ? armHalfW * 2 : 0),
    slotW: round1(slotW), slotH: round1(slotH),
    slotAreaCm2: round2(slotAreaCm2), targetSlotCm2: round2(targetSlotCm2),
    holesCm2: round2(holesCm2),
    armAreaCm2: round2(armAreaCm2), ductAreaCm2: round2(ductAreaCm2), windowsCm2: round2(windowsCm2), risersCm2: round2(risersCm2),
    fixedPathCm2: round2(fixedPathCm2), minPathCm2: round2(minPathCm2),
    choked: buildable && minPathCm2 + 0.01 < holesCm2,
    groundClearCm: round1(Math.max(0, legH - ductH)),
    riserX, riserZ, holeW, holeDepth, holeZ, armHalfW, steelT,
  };
}

// Перевірка колізій у плані: канал проти ніжок, отвори в днищі проти ніжок,
// отвори всередині слідів стояка й колектора. Порожній масив — усе чисто.
// Ніжки НЕ рухаємо (вони тримають піч) — рухається канал.
export function bottomIntakeCollisions(cfg) {
  const g = bottomIntakeGeometry(cfg);
  if (!g.buildable) return [];
  const d = +cfg?.dimensions?.depthCm || 55;
  const issues = [];
  const rear = -d / 2 + (g.rearEdgeCm || 0);
  const duct = { x0: -g.ductW / 2, x1: g.ductW / 2, z0: rear + g.ductD, z1: d / 2 };
  const arm = { x0: -g.armHalfW, x1: g.armHalfW, z0: rear, z1: rear + g.ductD };
  const holes = [-g.riserX, g.riserX].map((x) => rectOf(x, g.holeZ, g.holeW, g.holeDepth));
  const tubeT = g.square ? g.tubeT - 1 : 0;
  const risers = [-g.riserX, g.riserX].map((x) => rectOf(x, g.riserZ,
    tubeT || clamp(safeNum(cfg?.secondaryAir?.channelWidthCm, 5), 2, 12),
    tubeT || clamp(safeNum(cfg?.secondaryAir?.channelDepthCm, 4), 2, 10)));
  for (const [i, leg] of legFootprints(cfg).entries()) {
    if (rectsOverlap(duct, leg)) issues.push(`duct×leg${i}`);
    if (rectsOverlap(arm, leg)) issues.push(`arm×leg${i}`);
    for (const [j, hole] of holes.entries()) if (rectsOverlap(hole, leg)) issues.push(`hole${j}×leg${i}`);
  }
  for (const [j, hole] of holes.entries()) {
    if (!rectInside(arm, hole)) issues.push(`hole${j}⊄arm`);
    if (!rectInside(risers[j], hole)) issues.push(`hole${j}⊄riser`);
    if (hole.z1 - hole.z0 < 0.8 || hole.x1 - hole.x0 < 0.8) issues.push(`hole${j}_tiny`);
  }
  return issues;
}

export function saveConfig(cfg) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg)); } catch { /* ignore */ }
}

export function applyModelPreset(cfg, presetName) {
  const preset = MODEL_PRESETS[presetName];
  if (!preset) return cfg;
  const merged = deepMerge(cfg, preset.patch);
  // Тип бафля й дверцят - частина готової моделі: після прототипу звичайна модель знову має стару конструкцію, разом із
  // розмірами рами й плити, які designInternals інакше лишив би від нової.
  const p = preset.patch;
  if (!p.baffle?.type) { if (isFrameBaffle(merged)) merged.thermal = { ...merged.thermal, baffleRefractoryThicknessCm: 3, heatExchangePasses: 2 }; merged.baffle.type = 'plate'; }
  if (!p.door?.type) { if (isTubeDoor(merged)) Object.assign(merged.door, { frameThicknessCm: 3, glassInsetCm: 2 }); merged.door.type = 'strip'; }
  // Готова модель обирає дверцята так само навмисно, як і ручний слайдер —
  // цей розмір стає новим "бажаним" (див. door.preferredWidthCm/HeightCm).
  if (preset.patch.door) {
    merged.door.preferredWidthCm = merged.door.widthCm;
    merged.door.preferredHeightCm = merged.door.heightCm;
  }
  return normalizeConfig(merged);
}

// Чи це саме та піч, на якій нову конструкцію пораховано (корпус WS-3, сталь 4 мм, шамот 3 см, дверцята 28×28 см, труба вгору).
export function newDesignChecked(cfg) {
  const near = (v, k) => Math.abs(v / k - 1) <= FRAME_CHECKED_TOL;
  const { widthCm, depthCm, heightCm } = cfg.dimensions;
  return near(widthCm, FRAME_CHECKED_CM.w) && near(depthCm, FRAME_CHECKED_CM.d) && near(heightCm, FRAME_CHECKED_CM.h)
    && near(cfg.materials.steelThicknessMm, FRAME_CHECKED_STEEL_MM) && near(cfg.materials.firebrickThicknessCm, FRAME_CHECKED_BRICK_CM)
    && (!isFrameBaffle(cfg) || cfg.chimney.outlet !== 'rear') // задній вихід опускає раму: інша висота й інші отвори
    // Дверцята будь-якого типу: від їхньої ширини залежать кількість і ширина половинок бафля.
    && near(cfg.door.widthCm, FRAME_CHECKED_DOOR_CM) && near(cfg.door.heightCm, FRAME_CHECKED_DOOR_CM)
    && (!isFrameBaffle(cfg) || (near(cfg.baffle.heightCm, FRAME_CHECKED_BAFFLE.heightCm) && cfg.secondaryAir.holeCount === FRAME_CHECKED_BAFFLE.holes));
}

export function validateConfig(cfg) {
  const errors = [];
  const warnings = [];
  const steelCm = cfg.materials.steelThicknessMm / 10;
  const frame = isFrameBaffle(cfg) ? baffleFrameLayout(cfg) : null;
  const { w: usableW, h: usableH } = doorMaxCm(cfg, steelCm);
  const doorW = cfg.door.widthCm;
  const doorH = cfg.door.heightCm;
  const primarySpan = (cfg.primaryAir.holeCount - 1) * cfg.primaryAir.holeSpacingCm;

  // 1e-6 - похибка додавання: найбільші дверцята, які ставить сам designInternals, не є помилкою.
  if (doorW > usableW + 1e-6) errors.push({ code: 'DOOR_TOO_WIDE', values: { doorW, usableW } });
  if (doorH > usableH + 1e-6) errors.push({ code: 'DOOR_TOO_HIGH', values: { doorH, usableH } });
  // Рама з труби перевіряється своєю розкладкою: місце над переднім краєм, над подом і для вільних половинок.
  if (frame && !frame.fits) errors.push({ code: 'BAFFLE_FRAME_NO_ROOM', values: { w: cfg.dimensions.widthCm, d: cfg.dimensions.depthCm, h: cfg.dimensions.heightCm } });
  if ((frame || isTubeDoor(cfg)) && !newDesignChecked(cfg)) warnings.push({ code: 'NEW_DESIGN_UNCHECKED', values: { ...FRAME_CHECKED_CM, ...FRAME_CHECKED_BAFFLE, door: FRAME_CHECKED_DOOR_CM, steel: FRAME_CHECKED_STEEL_MM, brick: FRAME_CHECKED_BRICK_CM } });
  if (!frame && cfg.baffle.heightCm >= cfg.dimensions.heightCm - steelCm * 3) {
    errors.push({ code: 'BAFFLE_TOO_HIGH', values: { height: cfg.baffle.heightCm } });
  }
  if (primarySpan + cfg.primaryAir.holeDiameterCm > cfg.dimensions.widthCm - steelCm * 4) {
    errors.push({ code: 'PRIMARY_OUTSIDE', values: { span: primarySpan } });
  }
  if (!frame && cfg.baffle.frontGapCm >= cfg.dimensions.depthCm * 0.45) {
    warnings.push({ code: 'BAFFLE_GAP_LARGE', values: { gap: cfg.baffle.frontGapCm } });
  }
  // Двостороння перевірка димоходу: замала труба (ризик CO/димлення) і завелика (креозот).
  const thermalFlue = cfg.thermal || {};
  const insFlue = thermalFlue.insulationThicknessCm == null ? 3 : +thermalFlue.insulationThicknessCm;
  const linerFlue = cfg.materials.firebrickThicknessCm + insFlue;
  const fbW = Math.max(10, cfg.dimensions.widthCm - steelCm * 2 - linerFlue * 2);
  const fbD = Math.max(10, cfg.dimensions.depthCm - steelCm * 2 - linerFlue * 2);
  const fbH = Math.max(10, Math.min(baffleEffectiveHeightCm(cfg), cfg.dimensions.heightCm) - steelCm - linerFlue);
  const flueLiters = (fbW * fbD * fbH) / 1000;
  const flueDiaCm = cfg.chimney.diameterCm + steelCm; // внутрішній Ø (труба + стінка)
  const flueMinCm = Math.max(10, Math.min(18, 11 + flueLiters * 0.03));
  const flueMaxCm = Math.max(14, Math.min(25, 17 + flueLiters * 0.05));
  if (flueDiaCm < flueMinCm) {
    warnings.push({ code: 'CHIMNEY_NARROW', values: { diameter: cfg.chimney.diameterCm, min: +flueMinCm.toFixed(1) } });
  }
  if (flueDiaCm > flueMaxCm) {
    warnings.push({ code: 'CHIMNEY_LARGE', values: { diameter: cfg.chimney.diameterCm, max: +flueMaxCm.toFixed(1) } });
  }
  if (cfg.materials.firebrickThicknessCm > Math.min(cfg.dimensions.widthCm, cfg.dimensions.depthCm) / 8) {
    warnings.push({ code: 'LINING_THICK', values: { thickness: cfg.materials.firebrickThicknessCm } });
  }

  // Колізій-перевірки шарів на крайніх значеннях.
  const thermal = cfg.thermal || {};
  const insT = thermal.insulationThicknessCm == null ? 3 : +thermal.insulationThicknessCm;
  const refrT = thermal.baffleRefractoryThicknessCm == null ? 3 : +thermal.baffleRefractoryThicknessCm;
  const linerCm = cfg.materials.firebrickThicknessCm + insT;
  const innerW = cfg.dimensions.widthCm - steelCm * 2 - linerCm * 2;
  const innerD = cfg.dimensions.depthCm - steelCm * 2 - linerCm * 2;
  if (innerW < 8 || innerD < 8) {
    errors.push({ code: 'LINER_OVERFILL', values: { innerW: +innerW.toFixed(1), innerD: +innerD.toFixed(1) } });
  }
  if (!frame && cfg.baffle.heightCm + refrT >= cfg.dimensions.heightCm - steelCm * 2) {
    errors.push({ code: 'BAFFLE_REFRACTORY_HIGH', values: { height: cfg.baffle.heightCm, refractory: refrT } });
  }
  if (!frame && cfg.secondaryAir.channelWidthCm * 2 + 6 > innerW) {
    warnings.push({ code: 'SECONDARY_CHANNEL_WIDE', values: { width: cfg.secondaryAir.channelWidthCm, innerW: +innerW.toFixed(1) } });
  }
  if (hasDoorGlass(cfg) && cfg.airWash.channelWidthCm * 2 + cfg.door.widthCm > Math.max(innerW, 10) + 4) {
    warnings.push({ code: 'AIRWASH_CHANNEL_WIDE', values: { width: cfg.airWash.channelWidthCm, door: cfg.door.widthCm } });
  }
  // Козирок air-wash фізично не вміщується: піч із такими дверцятами в залізі не скласти. Дверцята без скла: козирка немає.
  const wash = airWashLayout(cfg, steelCm);
  if (wash && !wash.underShelf) warnings.push({ code: frame ? 'AIRWASH_HITS_LID' : 'AIRWASH_HITS_SHELF', values: { door: cfg.door.heightCm } });
  // Автопідбір опустив дверцята нижче за обрані, бо над ними не піднялася б заслінка повітря до дров: кажемо про це.
  if (!isTubeDoor(cfg) && +cfg.door.preferredHeightCm >= doorH + 1 && doorH + 1 <= cfg.dimensions.heightCm - 10
    && primaryGateRoomCm({ ...cfg, door: { ...cfg.door, heightCm: doorH + 1 } }, steelCm) < 0) {
    warnings.push({ code: 'DOOR_LOWERED', values: { door: doorH, wanted: +cfg.door.preferredHeightCm } });
  }
  // Найнижчі корпуси: заслінка не піднімається повністю навіть під найнижчими дверцятами.
  if (!isTubeDoor(cfg) && doorH <= 20 && primaryGateRoomCm(cfg, steelCm) < 0) warnings.push({ code: 'GATE_LOW', values: {} });
  if (wash && !wash.clearOfBaffle) warnings.push({ code: 'AIRWASH_HITS_BAFFLE', values: { door: cfg.door.heightCm } });
  const hoodDepth = (cfg.dimensions.depthCm / 2 - steelCm) - (cfg.chimney.diameterCm / 2 * 1.08) - 1.5 - flueAxisZ(cfg);
  if (!frame && hoodDepth < 5) warnings.push({ code: 'GAS_HOOD_TIGHT', values: { depth: +hoodDepth.toFixed(1) } });

  // Нижній вхід secondary. Це ПОПЕРЕДЖЕННЯ, а не помилка: піч без каналу
  // лишається валідною (secondary живиться, як і раніше, з-під днища), просто
  // повзуна на фасаді не буде.
  const intake = bottomIntakeGeometry(cfg);
  if (intake.enabled && !intake.buildable) {
    warnings.push({ code: 'BOTTOM_INTAKE_NO_ROOM', values: { legs: cfg.dimensions.legHeightCm, need: intake.square ? intake.tubeT + 2 : 4.5 } });
  }
  // Канал вужчий за самі отвори: витрату задає канал, а не повзун.
  if (intake.buildable && intake.choked) {
    warnings.push({ code: 'BOTTOM_INTAKE_CHOKED', values: { area: intake.minPathCm2, need: intake.holesCm2, ...(intake.square ? { square: true } : {}) } });
  }

  // Задній вихід: комір мусить фізично влізти між бафлем і кришкою.
  // Помилка (а не мовчазна підміна на 'top'), щоб користувач бачив причину.
  const rear = rearOutletLayout(cfg);
  if (cfg.chimney.outlet === 'rear' && !rear.fits) {
    errors.push({ code: 'REAR_OUTLET_NO_ROOM', values: { height: cfg.dimensions.heightCm, need: +(rear.yCm + rear.collarR + steelCm).toFixed(1) } });
  }
  // Довжину патрубка відносно практичної рекомендації (~0.4 м) перевіряє PhysicsModel
  // (попередження CONNECTOR_LONG); тут його НЕ дублюємо — інакше панель показувала
  // те саме двічі.
  // Задній тепловий екран доводиться обрізати під комір — у цьому місці
  // одностінна труба лишається без екрана, тож потрібен відступ від стіни.
  if (cfg.chimney.outlet === 'rear' && cfg.visibility && cfg.visibility.shields) {
    warnings.push({ code: 'REAR_SHIELD_CUT', values: { y: +rear.yCm.toFixed(1) } });
  }
  return { valid: errors.length === 0, errors, warnings };
}

// Посилання НЕ несе калібрування автора: воно множило потужність одержувача без
// його відома. Калібрування - властивість журналу конкретної людини, а не печі.
export function encodeConfig(cfg) {
  const { calibration: _calibration, ...shareable } = cfg || {};
  const bytes = new TextEncoder().encode(JSON.stringify(shareable));
  let binary = '';
  bytes.forEach((byte) => { binary += String.fromCharCode(byte); });
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// base64url -> текст JSON. Кидає на некоректному вході (викликач ловить).
export function decodeConfigText(value) {
  const v = String(value);
  const binary = atob(v.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - v.length % 4) % 4));
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

export function decodeConfig(value) {
  try { return JSON.parse(decodeConfigText(value)); } catch { return null; }
}

// Повітря за режимом: шлях у конфігу -> положення повзунка. Рама з труби при розпалі: топка ще холодна, і повітря бафля лише студило б
// дим, тож його засувку прикрито до найменшого (погоджена схема 2026-12-25, п. 7).
export function modeAir(cfg) {
  const p = OPERATION_PRESETS[cfg.operation.mode], shut = cfg.operation.mode === 'start-up' && isFrameBaffle(cfg);
  return { 'primaryAir.openPct': p.primaryAirOpenPct, 'operation.secondaryAirPct': shut ? INTAKE_MIN_STOP_PCT : p.secondaryAirPct, 'airWash.intakePct': p.airWashIntakePct };
}
export function applyModeAir(cfg) {
  for (const [path, v] of Object.entries(modeAir(cfg))) setByPath(cfg, path, v);
  return cfg;
}

export function applyModePreset(cfg, modeName) {
  const p = OPERATION_PRESETS[modeName] || OPERATION_PRESETS.medium;
  cfg.operation.mode = OPERATION_PRESETS[modeName] ? modeName : 'medium';
  applyModeAir(cfg);
  cfg.airWash.gapCm = p.airWashGapCm;
  cfg.operation.flameIntensity = p.flameIntensity;
  return normalizeConfig(cfg);
}
