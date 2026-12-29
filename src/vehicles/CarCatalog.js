// Full APEX CRASH car catalogue.
//
// - BMW M4 Competition is the procedural hero starter car.
// - BMW M2 Racing is the Sculta-authored bonus car that was integrated earlier.
// - Every other model is generated from compact data rows below so the
//   dealership can ship 100+ distinct, drivable cars without shipping 100+ GLBs.
//
// All performance numbers (stock and upgraded) are derived in Performance.js.

export const PAINTS = [
  {
    id: 'isleOfManGreen',
    name: 'Isle of Man Green',
    color: '#0c4b30',
    css: 'linear-gradient(135deg, #1c7c55 0%, #0b3f2a 45%, #041d12 100%)',
    metalness: 0.72,
    roughness: 0.27,
  },
  {
    id: 'sapphireBlack',
    name: 'Sapphire Black',
    color: '#0a0b0e',
    css: 'linear-gradient(135deg, #30343b 0%, #0d0f13 48%, #020304 100%)',
    metalness: 0.78,
    roughness: 0.22,
  },
  {
    id: 'alpineWhite',
    name: 'Alpine White',
    color: '#e7e7e2',
    css: 'linear-gradient(135deg, #ffffff 0%, #e9e8e3 46%, #b8b7b1 100%)',
    metalness: 0.16,
    roughness: 0.34,
  },
  {
    id: 'torontoRed',
    name: 'Toronto Red',
    color: '#8e161a',
    css: 'linear-gradient(135deg, #d53838 0%, #8b1418 48%, #3f0608 100%)',
    metalness: 0.64,
    roughness: 0.27,
  },
  {
    id: 'portimaoBlue',
    name: 'Portimão Blue',
    color: '#0d3c8d',
    css: 'linear-gradient(135deg, #2f70d6 0%, #0d3b86 48%, #061b45 100%)',
    metalness: 0.72,
    roughness: 0.26,
  },
  {
    id: 'saoPauloYellow',
    name: 'São Paulo Yellow',
    color: '#c9ae11',
    css: 'linear-gradient(135deg, #f6e155 0%, #c8aa0f 48%, #6b5c03 100%)',
    metalness: 0.46,
    roughness: 0.3,
  },
];

export const PAINT_BY_ID = new Map(PAINTS.map((paint) => [paint.id, paint]));

export function getPaint(paintId) {
  return PAINT_BY_ID.get(paintId) || PAINTS[0];
}

export const BMW_M4 = {
  id: 'bmw_m4',
  brand: 'BMW',
  model: 'M4 Competition',
  fullName: 'BMW M4 Competition',
  year: 2025,
  price: 86000,
  tier: 'sport',
  style: 'coupe',
  paintDefault: 'isleOfManGreen',
  badge: 'BMW M · COMPETITION',
  blurb: 'The starter hero. 503 hp twin-turbo inline-six, M xDrive and a chassis that flatters a clean lap.',
  specs: {
    engine: '3.0L Twin-Turbo I6',
    powerHp: 503,
    torqueNm: 650,
    zeroToSixty: 3.9,
    topSpeedMph: 180,
    weightKg: 1725,
    drivetrain: 'M xDrive',
    transmission: '8-speed M Steptronic',
    lengthMm: 4794,
    widthMm: 1887,
    heightMm: 1393,
    wheelbaseMm: 2857,
  },
  physics: {
    massKg: 1725,
    wheelbase: 2.857,
    halfLength: 2.40,
    halfWidth: 0.94,
    maxSpeedMph: 180,
    maxSpeedMps: 80.47,
    maxReverseMps: 10.5,
    launchAccel: 8.6,
    brakeDecel: 14.5,
    handbrakeDecel: 7.2,
    rollingDrag: 0.25,
    airDrag: 0.00008,
    maxSteerLow: 0.55,
    maxSteerHigh: 0.055,
    steerRate: 2.7,
    steerReturnRate: 4.2,
    lateralGrip: 9.6,
    handbrakeGrip: 1.55,
    maxLatAccel: 12.5,
    handbrakeYawBoost: 0.9,
    gears: [
      { upMph: 34, rpmSpan: 1.0 },
      { upMph: 58, rpmSpan: 0.9 },
      { upMph: 82, rpmSpan: 0.82 },
      { upMph: 106, rpmSpan: 0.74 },
      { upMph: 128, rpmSpan: 0.68 },
      { upMph: 149, rpmSpan: 0.62 },
      { upMph: 168, rpmSpan: 0.56 },
      { upMph: 999, rpmSpan: 0.5 },
    ],
    idleRpm: 850,
    redlineRpm: 7200,
    shiftTime: 0.13,
  },
};

// 2026 BMW M2 Racing — Sculta-authored customer race car (313 hp B48 turbo).
export const BMW_M2_RACING = {
  id: 'bmw_m2_racing',
  brand: 'BMW',
  model: 'M2 Racing',
  fullName: 'BMW M2 Racing',
  year: 2026,
  price: 195000,
  tier: 'sport',
  style: 'coupe',
  paintDefault: 'alpineWhite',
  blurb: 'Entry for experts. B48 four-cylinder turbo, FIA roll cage, CFRP roof.',
  badge: 'M MOTORSPORT · CUSTOMER RACING',
  assetUrl: './assets/models/bmw-m2-racing.glb',
  sourceUrl: './assets/models/bmw_m2_racing.sculta',
  specs: {
    engine: '2.0L Turbo I4 (B48)',
    powerHp: 313,
    powerKw: 230,
    torqueNm: 420,
    displacementCc: 1998,
    zeroToSixty: 4.4,
    topSpeedMph: 168,
    topSpeedKmh: 270,
    weightKg: 1498,
    drivetrain: 'Rear-wheel drive · mechanical LSD',
    transmission: '7-speed ZF 8HP',
    lengthMm: 4587,
    widthMm: 2068,
    heightMm: 1369,
    wheelbaseMm: 2857,
    wheels: '10x18 forged rims · Goodyear 265/660 R18',
    brakes: 'M Compound discs · motorsport pads',
    safety: 'Welded FIA roll cage · ATL FT3 fuel cell',
    roof: 'CFRP carbon roof',
  },
  physics: {
    massKg: 1498,
    wheelbase: 2.857,
    halfLength: 2.295,
    halfWidth: 0.97,
    maxSpeedMph: 168,
    maxSpeedMps: 75.08,
    maxReverseMps: 10.0,
    launchAccel: 7.0,
    brakeDecel: 16.5,
    handbrakeDecel: 8.0,
    rollingDrag: 0.22,
    airDrag: 0.000082,
    maxSteerLow: 0.52,
    maxSteerHigh: 0.048,
    steerRate: 2.9,
    steerReturnRate: 4.4,
    lateralGrip: 11.4,
    handbrakeGrip: 1.7,
    maxLatAccel: 14.2,
    handbrakeYawBoost: 0.95,
    gears: [
      { upMph: 32, rpmSpan: 1.0 },
      { upMph: 54, rpmSpan: 0.9 },
      { upMph: 76, rpmSpan: 0.82 },
      { upMph: 98, rpmSpan: 0.74 },
      { upMph: 120, rpmSpan: 0.68 },
      { upMph: 143, rpmSpan: 0.62 },
      { upMph: 999, rpmSpan: 0.55 },
    ],
    idleRpm: 950,
    redlineRpm: 7200,
    shiftTime: 0.09,
  },
};

export const FASTEST_CAR_ID = 'lamborghini_aventador_svj';

// Rows: [model, style, tier, powerHp, topSpeedMph, zeroToSixty, weightKg, priceUsd, year]
// House rule: every stock car is capped at 212 mph so the Aventador SVJ (217)
// is unambiguously the fastest stock car in the game.
const MODEL_ROWS = {
  Toyota: [
    ['GR86', 'coupe', 'street', 228, 140, 6.3, 1270, 32000, 2024],
    ['GR Supra RZ', 'coupe', 'sport', 382, 155, 4.3, 1520, 58000, 2024],
    ['GR Yaris', 'hatch', 'sport', 300, 143, 5.2, 1280, 42000, 2024],
    ['GR Corolla', 'hatch', 'sport', 300, 149, 4.9, 1445, 40000, 2024],
    ['Camry TRD', 'sedan', 'street', 301, 135, 5.8, 1615, 36000, 2024],
    ['Corolla', 'sedan', 'street', 169, 121, 8.6, 1350, 23000, 2024],
    ['Hilux GR Sport', 'suv', 'street', 221, 112, 9.4, 2110, 48000, 2024],
    ['Land Cruiser 300', 'suv', 'sport', 409, 137, 6.7, 2495, 92000, 2024],
    ['Tundra TRD Pro', 'suv', 'street', 389, 115, 6.9, 2650, 72000, 2024],
    ['Prius', 'hatch', 'street', 194, 115, 7.2, 1420, 30000, 2024],
    ['Century', 'sedan', 'sport', 425, 130, 5.8, 2300, 180000, 2024],
    ['Sequoia', 'suv', 'street', 437, 116, 6.6, 2800, 80000, 2024],
  ],
  BMW: [
    ['M2', 'coupe', 'sport', 453, 177, 4.1, 1725, 65000, 2024],
    ['M3 Competition', 'sedan', 'sport', 503, 180, 3.8, 1730, 78000, 2024],
    ['M3 Touring', 'wagon', 'sport', 503, 174, 3.7, 1865, 82000, 2024],
    ['M5 CS', 'sedan', 'super', 627, 190, 3.0, 1825, 142000, 2024],
    ['M8 Competition', 'coupe', 'super', 617, 190, 3.2, 1885, 146000, 2024],
    ['i8', 'coupe', 'sport', 369, 155, 4.4, 1560, 148000, 2020],
    ['i4 M50', 'sedan', 'sport', 536, 140, 3.9, 2290, 69000, 2024],
    ['XM Label', 'suv', 'super', 738, 175, 3.8, 2750, 186000, 2024],
    ['X5 M Competition', 'suv', 'super', 617, 177, 3.9, 2400, 126000, 2024],
    ['Z4 M40i', 'coupe', 'sport', 382, 155, 4.5, 1600, 66000, 2024],
    ['M4 CSL', 'coupe', 'super', 543, 191, 3.7, 1625, 140000, 2024],
  ],
  Ferrari: [
    ['296 GTB', 'supercar', 'super', 819, 205, 2.9, 1470, 340000, 2024],
    ['SF90 Stradale', 'supercar', 'hyper', 986, 211, 2.5, 1570, 520000, 2024],
    ['F8 Tributo', 'supercar', 'super', 710, 211, 2.9, 1435, 290000, 2023],
    ['Roma', 'coupe', 'super', 612, 199, 3.4, 1570, 250000, 2024],
    ['Purosangue', 'suv', 'super', 715, 193, 3.3, 2030, 390000, 2024],
    ['812 Superfast', 'coupe', 'super', 789, 211, 2.9, 1630, 350000, 2022],
    ['488 Pista', 'supercar', 'super', 710, 211, 2.9, 1385, 360000, 2020],
    ['LaFerrari', 'hypercar', 'hyper', 949, 217, 2.6, 1585, 1500000, 2015],
    ['Enzo', 'hypercar', 'hyper', 651, 218, 3.1, 1365, 1300000, 2004],
    ['599 GTO', 'coupe', 'super', 661, 208, 3.3, 1605, 420000, 2010],
    ['12Cilindri', 'coupe', 'super', 819, 211, 2.9, 1560, 400000, 2025],
    ['Daytona SP3', 'hypercar', 'hyper', 828, 211, 2.8, 1485, 1900000, 2024],
    ['F40', 'hypercar', 'hyper', 471, 201, 3.8, 1200, 1400000, 1987],
  ],
  Lamborghini: [
    ['Aventador SVJ', 'hypercar', 'hyper', 759, 217, 2.5, 1525, 2150000, 2021],
    ['Revuelto', 'hypercar', 'hyper', 1001, 217, 2.6, 1772, 1980000, 2025],
    ['Huracán STO', 'supercar', 'super', 630, 202, 3.0, 1339, 330000, 2024],
    ['Huracán EVO', 'supercar', 'super', 631, 202, 2.9, 1422, 245000, 2024],
    ['Urus Performante', 'suv', 'super', 657, 190, 3.3, 2150, 265000, 2024],
    ['Gallardo LP570-4', 'supercar', 'super', 562, 202, 3.4, 1340, 210000, 2013],
    ['Murciélago LP670-4 SV', 'supercar', 'super', 661, 212, 3.2, 1565, 420000, 2010],
    ['Diablo GT', 'supercar', 'super', 575, 208, 3.9, 1460, 360000, 1999],
    ['Countach LPI 800-4', 'hypercar', 'hyper', 803, 221, 2.8, 1595, 1900000, 2022],
    ['Sián FKP 37', 'hypercar', 'hyper', 807, 217, 2.8, 1610, 1850000, 2021],
    ['Veneno', 'hypercar', 'hyper', 740, 221, 2.8, 1450, 1900000, 2013],
    ['Centenario', 'hypercar', 'hyper', 759, 217, 2.8, 1520, 1850000, 2017],
    ['Essenza SCV12', 'hypercar', 'hyper', 819, 211, 2.6, 1370, 1900000, 2023],
    ['LM002', 'suv', 'sport', 444, 130, 7.8, 2700, 300000, 1993],
  ],
  'Mercedes-AMG': [
    ['GT Black Series', 'supercar', 'super', 720, 202, 3.2, 1615, 360000, 2024],
    ['GT 63 S', 'coupe', 'super', 630, 196, 3.1, 1970, 170000, 2024],
    ['One', 'hypercar', 'hyper', 1049, 219, 2.7, 1695, 1900000, 2024],
    ['C63 S E Performance', 'sedan', 'sport', 671, 174, 3.4, 2111, 99000, 2024],
    ['E63 S', 'sedan', 'super', 603, 186, 3.4, 1880, 128000, 2023],
    ['SL63', 'supercar', 'super', 577, 196, 3.6, 1970, 190000, 2024],
    ['S63', 'sedan', 'super', 791, 196, 3.3, 2595, 205000, 2024],
    ['A45 S', 'hatch', 'sport', 415, 168, 3.9, 1550, 72000, 2024],
    ['CLA45 S', 'sedan', 'sport', 415, 168, 4.0, 1630, 70000, 2024],
    ['G63', 'suv', 'super', 577, 137, 4.5, 2560, 180000, 2024],
    ['GLC63 S', 'suv', 'sport', 503, 174, 3.8, 2050, 92000, 2024],
    ['Maybach S680', 'sedan', 'super', 621, 155, 4.4, 2480, 230000, 2024],
    ['GLE63 S', 'suv', 'sport', 603, 174, 3.7, 2490, 124000, 2024],
    ['AMG GT R', 'supercar', 'super', 577, 198, 3.6, 1555, 240000, 2021],
  ],
  Porsche: [
    ['911 Turbo S', 'coupe', 'super', 640, 205, 2.6, 1640, 230000, 2024],
    ['911 GT3 RS', 'supercar', 'super', 518, 184, 3.0, 1450, 260000, 2024],
    ['918 Spyder', 'hypercar', 'hyper', 874, 214, 2.5, 1675, 1500000, 2015],
    ['Taycan Turbo S', 'sedan', 'super', 750, 162, 2.8, 2295, 190000, 2024],
    ['718 Cayman GT4 RS', 'coupe', 'super', 493, 196, 3.2, 1415, 160000, 2024],
    ['Panamera Turbo S', 'sedan', 'super', 621, 196, 3.1, 2070, 190000, 2024],
    ['Cayenne Turbo GT', 'suv', 'super', 640, 190, 3.3, 2220, 190000, 2024],
    ['Macan Turbo', 'suv', 'sport', 434, 162, 4.3, 1945, 96000, 2024],
    ['Carrera GT', 'hypercar', 'hyper', 603, 205, 3.6, 1380, 1100000, 2004],
    ['959', 'coupe', 'super', 444, 197, 3.7, 1450, 650000, 1987],
  ],
  Audi: [
    ['R8 V10 Performance', 'supercar', 'super', 602, 205, 3.1, 1595, 210000, 2024],
    ['RS6 Avant', 'wagon', 'super', 591, 190, 3.4, 2075, 125000, 2024],
    ['RS7 Sportback', 'sedan', 'super', 591, 190, 3.4, 2065, 130000, 2024],
    ['TT RS', 'coupe', 'sport', 394, 174, 3.6, 1515, 72000, 2022],
    ['RS3', 'sedan', 'sport', 394, 180, 3.8, 1570, 62000, 2024],
    ['RS5', 'coupe', 'sport', 444, 174, 3.7, 1770, 80000, 2024],
    ['Q8 RS', 'suv', 'super', 591, 190, 3.6, 2430, 145000, 2024],
    ['e-tron GT RS', 'sedan', 'super', 637, 190, 3.3, 2345, 160000, 2024],
  ],
  Nissan: [
    ['GT-R Nismo', 'supercar', 'super', 600, 196, 2.8, 1720, 220000, 2024],
    ['GT-R R34', 'supercar', 'super', 276, 180, 4.6, 1560, 165000, 1999],
    ['GT-R R35', 'supercar', 'super', 565, 193, 2.9, 1740, 125000, 2016],
    ['Silvia S15', 'coupe', 'sport', 247, 155, 5.4, 1240, 48000, 2000],
    ['Skyline GT-R R32', 'coupe', 'sport', 276, 155, 5.0, 1430, 95000, 1990],
    ['370Z Nismo', 'coupe', 'sport', 350, 155, 4.8, 1495, 52000, 2020],
    ['Z Performance', 'coupe', 'sport', 400, 155, 4.5, 1600, 66000, 2024],
    ['Patrol Nismo', 'suv', 'street', 428, 130, 7.2, 2800, 90000, 2022],
  ],
  Honda: [
    ['NSX Type S', 'supercar', 'super', 600, 191, 2.9, 1725, 190000, 2022],
    ['Civic Type R', 'hatch', 'sport', 315, 171, 5.2, 1429, 45000, 2024],
    ['S2000', 'coupe', 'sport', 240, 150, 5.8, 1250, 60000, 2004],
    ['Accord 2.0T', 'sedan', 'street', 252, 130, 6.3, 1550, 30000, 2022],
    ['Prelude', 'coupe', 'street', 200, 130, 7.0, 1295, 26000, 2026],
    ['Integra Type R', 'coupe', 'sport', 195, 145, 6.2, 1100, 42000, 2001],
    ['CR-V Hybrid', 'suv', 'street', 204, 115, 8.8, 1710, 38000, 2024],
    ['Passport TrailSport', 'suv', 'street', 280, 125, 7.0, 1940, 48000, 2024],
  ],
  Ford: [
    ['Mustang GT', 'coupe', 'sport', 486, 166, 4.3, 1705, 48000, 2024],
    ['Mustang Shelby GT500', 'coupe', 'super', 760, 180, 3.3, 1815, 115000, 2022],
    ['GT', 'hypercar', 'hyper', 647, 216, 2.9, 1385, 1600000, 2020],
    ['F-150 Raptor R', 'suv', 'sport', 700, 112, 4.6, 2900, 110000, 2024],
    ['Bronco Raptor', 'suv', 'sport', 418, 111, 5.9, 2600, 90000, 2024],
    ['Focus RS', 'hatch', 'sport', 350, 165, 4.6, 1550, 48000, 2017],
    ['Ranger Raptor', 'suv', 'sport', 405, 124, 5.9, 2450, 68000, 2024],
  ],
  McLaren: [
    ['720S', 'supercar', 'super', 710, 212, 2.8, 1420, 330000, 2023],
    ['765LT', 'supercar', 'super', 755, 205, 2.7, 1229, 390000, 2022],
    ['Senna', 'hypercar', 'hyper', 789, 212, 2.7, 1309, 1200000, 2019],
    ['P1', 'hypercar', 'hyper', 903, 212, 2.6, 1490, 1600000, 2014],
    ['Artura', 'supercar', 'super', 671, 205, 2.9, 1495, 260000, 2024],
    ['F1', 'hypercar', 'hyper', 627, 240, 3.1, 1138, 1900000, 1993],
    ['570S', 'supercar', 'super', 562, 204, 3.1, 1313, 220000, 2020],
    ['Speedtail', 'hypercar', 'hyper', 1035, 217, 2.6, 1595, 1800000, 2021],
  ],
  'Aston Martin': [
    ['Valkyrie', 'hypercar', 'hyper', 1160, 217, 2.6, 1270, 1900000, 2023],
    ['DBS Superleggera', 'supercar', 'super', 715, 211, 3.3, 1840, 340000, 2023],
    ['Vantage', 'coupe', 'super', 656, 202, 3.4, 1600, 190000, 2024],
    ['DB12', 'coupe', 'super', 671, 202, 3.5, 1685, 260000, 2024],
    ['Vulcan', 'hypercar', 'hyper', 820, 208, 2.9, 1350, 1800000, 2016],
    ['One-77', 'hypercar', 'hyper', 750, 220, 3.6, 1630, 1700000, 2011],
  ],
  Chevrolet: [
    ['Corvette Z06', 'supercar', 'super', 670, 195, 2.7, 1650, 115000, 2024],
    ['Corvette ZR1', 'supercar', 'super', 755, 233, 2.6, 1650, 175000, 2019],
    ['Corvette Stingray', 'supercar', 'super', 495, 194, 2.9, 1527, 72000, 2024],
    ['Camaro ZL1', 'coupe', 'super', 650, 190, 3.4, 1765, 78000, 2024],
    ['Corvette C7 Z06', 'supercar', 'super', 650, 205, 2.9, 1598, 90000, 2017],
  ],
  Dodge: [
    ['Challenger SRT Hellcat', 'coupe', 'super', 717, 199, 3.4, 2019, 76000, 2023],
    ['Challenger SRT Demon 170', 'coupe', 'super', 1025, 215, 1.7, 1940, 130000, 2023],
    ['Charger SRT Hellcat', 'sedan', 'super', 717, 196, 3.6, 2040, 82000, 2023],
    ['Viper ACR', 'supercar', 'super', 645, 177, 3.3, 1560, 160000, 2017],
    ['Durango SRT Hellcat', 'suv', 'super', 710, 180, 3.5, 2580, 104000, 2024],
  ],
  Koenigsegg: [
    ['Jesko', 'hypercar', 'hyper', 1280, 212, 2.5, 1320, 1850000, 2024],
    ['Agera RS', 'hypercar', 'hyper', 1160, 212, 2.6, 1395, 1700000, 2018],
    ['Regera', 'hypercar', 'hyper', 1500, 212, 2.7, 1590, 1800000, 2022],
    ['CC850', 'hypercar', 'hyper', 1385, 212, 2.7, 1385, 1700000, 2024],
    ['One:1', 'hypercar', 'hyper', 1341, 212, 2.6, 1360, 1800000, 2015],
  ],
  Bugatti: [
    ['Chiron Super Sport', 'hypercar', 'hyper', 1578, 212, 2.5, 1995, 1850000, 2023],
    ['Veyron Super Sport', 'hypercar', 'hyper', 1183, 212, 2.5, 1888, 1500000, 2011],
    ['Divo', 'hypercar', 'hyper', 1479, 212, 2.5, 1961, 1800000, 2022],
    ['Centodieci', 'hypercar', 'hyper', 1578, 212, 2.5, 1976, 1850000, 2023],
    ['Bolide', 'hypercar', 'hyper', 1578, 212, 2.4, 1450, 1850000, 2024],
    ['Mistral', 'hypercar', 'hyper', 1578, 212, 2.5, 1995, 1850000, 2025],
  ],
  Pagani: [
    ['Huayra R', 'hypercar', 'hyper', 838, 212, 2.7, 1050, 1850000, 2023],
    ['Huayra BC', 'hypercar', 'hyper', 789, 212, 2.7, 1218, 1600000, 2020],
    ['Zonda Revolucion', 'hypercar', 'hyper', 789, 212, 2.7, 1070, 1720000, 2014],
    ['Utopia', 'hypercar', 'hyper', 852, 217, 2.7, 1280, 1900000, 2024],
  ],
  Mazda: [
    ['MX-5 Miata RF', 'coupe', 'street', 181, 136, 6.5, 1135, 38000, 2024],
    ['RX-7 Spirit R', 'coupe', 'sport', 276, 155, 5.3, 1280, 85000, 2002],
    ['Mazda3 Turbo', 'hatch', 'street', 250, 134, 6.1, 1625, 36000, 2024],
    ['CX-5 Turbo', 'suv', 'street', 256, 130, 7.2, 1760, 41000, 2024],
    ['MX-5', 'coupe', 'street', 181, 136, 6.5, 1105, 32000, 2024],
  ],
  Subaru: [
    ['WRX STI', 'sedan', 'sport', 341, 157, 4.9, 1590, 50000, 2021],
    ['BRZ tS', 'coupe', 'street', 232, 140, 6.1, 1315, 36000, 2024],
    ['WRX', 'sedan', 'sport', 271, 145, 5.5, 1590, 38000, 2024],
    ['Forester XT', 'suv', 'street', 250, 130, 6.5, 1750, 39000, 2024],
  ],
  Lexus: [
    ['LFA', 'supercar', 'hyper', 552, 202, 3.7, 1615, 950000, 2012],
    ['LC500', 'coupe', 'sport', 471, 168, 4.7, 1940, 105000, 2024],
    ['RC F', 'coupe', 'sport', 472, 168, 4.4, 1815, 82000, 2024],
    ['IS500', 'sedan', 'sport', 472, 155, 4.4, 1770, 76000, 2024],
    ['LX600', 'suv', 'sport', 415, 137, 6.8, 2700, 110000, 2024],
  ],
  Tesla: [
    ['Model S Plaid', 'sedan', 'super', 1020, 200, 2.1, 2162, 95000, 2024],
    ['Roadster', 'supercar', 'hyper', 1100, 212, 2.1, 1850, 1800000, 2025],
    ['Model 3 Performance', 'sedan', 'sport', 510, 163, 3.1, 1845, 56000, 2024],
    ['Model X Plaid', 'suv', 'super', 1020, 163, 2.6, 2465, 105000, 2024],
  ],
  Genesis: [
    ['G70 3.3T', 'sedan', 'sport', 365, 168, 4.5, 1685, 55000, 2024],
    ['G80 3.5T', 'sedan', 'sport', 375, 162, 4.7, 1905, 68000, 2024],
    ['GV70 3.5T', 'suv', 'sport', 375, 155, 4.7, 2055, 64000, 2024],
    ['GV80', 'suv', 'sport', 375, 150, 5.0, 2250, 76000, 2024],
  ],
  Jaguar: [
    ['F-Type R', 'coupe', 'super', 575, 186, 3.5, 1740, 115000, 2024],
    ['XJ220', 'supercar', 'hyper', 542, 217, 3.6, 1470, 950000, 1994],
    ['E-Type', 'coupe', 'street', 265, 150, 6.9, 1315, 160000, 1968],
  ],
  Lotus: [
    ['Emira', 'supercar', 'sport', 400, 180, 4.2, 1405, 96000, 2024],
    ['Evija', 'hypercar', 'hyper', 2000, 217, 2.8, 1887, 1900000, 2024],
    ['Exige Cup 430', 'supercar', 'super', 430, 180, 3.2, 1113, 150000, 2021],
  ],
  Maserati: [
    ['MC20', 'supercar', 'super', 621, 202, 2.9, 1500, 250000, 2024],
    ['GranTurismo Trofeo', 'coupe', 'super', 542, 199, 3.5, 1895, 185000, 2024],
    ['Levante Trofeo', 'suv', 'super', 580, 190, 3.8, 2170, 175000, 2024],
  ],
  'Alfa Romeo': [
    ['Giulia GTAm', 'sedan', 'super', 533, 191, 3.6, 1580, 195000, 2024],
    ['4C', 'supercar', 'sport', 237, 160, 4.5, 925, 78000, 2020],
    ['33 Stradale', 'hypercar', 'hyper', 620, 207, 2.9, 1500, 1700000, 2024],
  ],
  'Rolls-Royce': [
    ['Phantom', 'sedan', 'super', 563, 155, 5.1, 2560, 480000, 2024],
    ['Spectre', 'coupe', 'super', 577, 155, 4.4, 2890, 430000, 2024],
    ['Cullinan', 'suv', 'super', 563, 155, 5.0, 2660, 400000, 2024],
  ],
  Bentley: [
    ['Continental GT Speed', 'coupe', 'super', 650, 208, 3.5, 2335, 290000, 2024],
    ['Bentayga Speed', 'suv', 'super', 626, 190, 3.9, 2490, 260000, 2024],
    ['Mulliner Batur', 'coupe', 'super', 740, 209, 3.3, 2430, 1950000, 2024],
  ],
};

const STYLE_PROFILES = {
  coupe: { length: 4.55, width: 1.9, height: 1.34, gearCount: 7, grip: 1.07, brake: 1.0, steer: 0.55, label: 'Coupe' },
  supercar: { length: 4.6, width: 2.0, height: 1.18, gearCount: 8, grip: 1.2, brake: 1.08, steer: 0.52, label: 'Supercar' },
  hypercar: { length: 4.7, width: 2.04, height: 1.12, gearCount: 8, grip: 1.3, brake: 1.14, steer: 0.5, label: 'Hypercar' },
  sedan: { length: 4.9, width: 1.9, height: 1.44, gearCount: 7, grip: 0.95, brake: 0.96, steer: 0.55, label: 'Sedan' },
  hatch: { length: 4.15, width: 1.8, height: 1.43, gearCount: 6, grip: 0.92, brake: 0.94, steer: 0.57, label: 'Hatchback' },
  suv: { length: 4.95, width: 2.0, height: 1.78, gearCount: 6, grip: 0.78, brake: 0.9, steer: 0.47, label: 'SUV / 4x4' },
  wagon: { length: 4.85, width: 1.9, height: 1.46, gearCount: 7, grip: 0.9, brake: 0.96, steer: 0.54, label: 'Wagon' },
};

const TIER_LABELS = { street: 'Street', sport: 'Sport', super: 'Supercar', hyper: 'Hypercar', starter: 'Starter' };
const TIER_INDEX = { street: 0, starter: 0, sport: 1, super: 2, hyper: 3 };
const TIER_REDLINE = { street: 6800, starter: 6800, sport: 7200, super: 7600, hyper: 8000 };

const BRAND_PAINTS = {
  Toyota: ['alpineWhite', 'torontoRed', 'saoPauloYellow'],
  BMW: ['alpineWhite', 'portimaoBlue', 'sapphireBlack'],
  Ferrari: ['torontoRed', 'saoPauloYellow', 'alpineWhite'],
  Lamborghini: ['saoPauloYellow', 'isleOfManGreen', 'torontoRed'],
  'Mercedes-AMG': ['sapphireBlack', 'alpineWhite', 'portimaoBlue'],
  Porsche: ['alpineWhite', 'torontoRed', 'saoPauloYellow'],
  Audi: ['sapphireBlack', 'alpineWhite', 'portimaoBlue'],
  Nissan: ['alpineWhite', 'torontoRed', 'sapphireBlack'],
  Honda: ['alpineWhite', 'torontoRed', 'saoPauloYellow'],
  Ford: ['portimaoBlue', 'torontoRed', 'saoPauloYellow'],
  McLaren: ['saoPauloYellow', 'portimaoBlue', 'torontoRed'],
  'Aston Martin': ['isleOfManGreen', 'alpineWhite', 'sapphireBlack'],
  Chevrolet: ['torontoRed', 'saoPauloYellow', 'alpineWhite'],
  Dodge: ['torontoRed', 'sapphireBlack', 'saoPauloYellow'],
  Koenigsegg: ['alpineWhite', 'sapphireBlack', 'portimaoBlue'],
  Bugatti: ['portimaoBlue', 'sapphireBlack', 'alpineWhite'],
  Pagani: ['saoPauloYellow', 'sapphireBlack', 'torontoRed'],
  Mazda: ['torontoRed', 'alpineWhite', 'saoPauloYellow'],
  Subaru: ['portimaoBlue', 'alpineWhite', 'torontoRed'],
  Lexus: ['alpineWhite', 'sapphireBlack', 'portimaoBlue'],
  Tesla: ['alpineWhite', 'sapphireBlack', 'portimaoBlue'],
  Genesis: ['sapphireBlack', 'alpineWhite', 'portimaoBlue'],
  Jaguar: ['isleOfManGreen', 'sapphireBlack', 'alpineWhite'],
  Lotus: ['saoPauloYellow', 'isleOfManGreen', 'alpineWhite'],
  Maserati: ['portimaoBlue', 'sapphireBlack', 'alpineWhite'],
  'Alfa Romeo': ['torontoRed', 'alpineWhite', 'sapphireBlack'],
  'Rolls-Royce': ['alpineWhite', 'sapphireBlack', 'portimaoBlue'],
  Bentley: ['isleOfManGreen', 'sapphireBlack', 'alpineWhite'],
};

function slugify(value) {
  return String(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function engineFor(brand, style, tier, hp, model) {
  if (brand === 'Tesla') return 'Tri-Motor Electric';
  if (brand === 'Lotus' && model === 'Evija') return 'Quad-Motor Electric';
  if (hp >= 1000) return 'Quad-Turbo V8';
  if (hp >= 750) return brand === 'Ferrari' || brand === 'Lamborghini' ? '6.5L V12' : '4.0L Twin-Turbo V8';
  if (hp >= 550) return '4.0L Twin-Turbo V8';
  if (hp >= 380) return brand === 'BMW' || /AMG/.test(brand) || brand === 'Toyota' ? '3.0L Twin-Turbo I6' : '3.0L Twin-Turbo V6';
  if (hp >= 260) return '2.0L Turbo I4';
  if (style === 'suv' || brand === 'Rolls-Royce' || brand === 'Bentley') return '6.0L Twin-Turbo V8';
  return '2.0L I4';
}

function drivetrainFor(brand, style, hp, model) {
  if (brand === 'Tesla') return 'Dual / Tri-motor AWD';
  if (brand === 'Lamborghini' || brand === 'Bugatti') return 'AWD';
  if (style === 'suv') return 'AWD';
  if (brand === 'Porsche' || brand === 'Audi' || brand === 'Koenigsegg') return hp > 500 ? 'AWD' : 'RWD';
  if (hp >= 650) return 'AWD';
  return 'RWD';
}

function transmissionFor(brand, tier) {
  if (brand === 'Tesla') return 'Single-speed reduction';
  if (tier === 'hyper' || tier === 'super') return '8-speed dual-clutch';
  if (tier === 'sport') return '8-speed automatic';
  return '6-speed manual';
}

function makeGenericCar(brand, row, index) {
  const [model, style, tier, powerHp, topSpeedRow, zeroRow, weightKg, price, year] = row;
  const sp = STYLE_PROFILES[style];
  const id = `${slugify(brand)}_${slugify(model)}`;
  const tierIdx = TIER_INDEX[tier] ?? 1;
  const isSvj = id === FASTEST_CAR_ID;
  // House rule: the Aventador SVJ must be the fastest stock car by both top
  // speed and launch. Everything else is capped just below it.
  const topSpeedMph = isSvj ? 217 : Math.min(212, topSpeedRow);
  const zeroToSixty = isSvj ? 2.5 : Math.max(2.6, zeroRow);
  const length = sp.length + (tier === 'hyper' ? 0.08 : 0) + (style === 'suv' ? 0.12 : 0);
  const width = sp.width + (tier === 'hyper' ? 0.04 : 0);
  const height = sp.height;
  const wheelbase = length * 0.61;
  const topSpeedMps = topSpeedMph / 2.236936;
  const launchAccel = Math.min(16, Math.max(2.5, 33.5 / zeroToSixty));
  const gearCount = powerHp >= 700 ? 8 : powerHp >= 450 ? 7 : 6;
  const gears = [];
  for (let i = 0; i < gearCount - 1; i += 1) {
    const fraction = Math.pow((i + 1) / gearCount, 0.9);
    gears.push({ upMph: Math.max(18, Math.round(topSpeedMph * fraction)), rpmSpan: 1.0 - i * 0.065 });
  }
  gears.push({ upMph: 999, rpmSpan: 0.5 });
  const paintList = BRAND_PAINTS[brand] || ['alpineWhite', 'sapphireBlack', 'portimaoBlue'];
  const paintDefault = paintList[(index + model.length) % paintList.length];

  const specs = {
    engine: engineFor(brand, style, tier, powerHp, model),
    powerHp,
    torqueNm: Math.round(powerHp * (style === 'suv' ? 1.55 : 1.18)),
    zeroToSixty,
    topSpeedMph,
    weightKg,
    drivetrain: drivetrainFor(brand, style, powerHp, model),
    transmission: transmissionFor(brand, tier),
    lengthMm: Math.round(length * 1000),
    widthMm: Math.round(width * 1000),
    heightMm: Math.round(height * 1000),
    wheelbaseMm: Math.round(wheelbase * 1000),
  };

  const physics = {
    massKg: weightKg,
    wheelbase,
    halfLength: length / 2,
    halfWidth: width / 2,
    maxSpeedMph: topSpeedMph,
    maxSpeedMps: topSpeedMps,
    maxReverseMps: 10.2,
    launchAccel,
    brakeDecel: (12.0 + tierIdx * 1.4) * sp.brake,
    handbrakeDecel: style === 'suv' ? 6.5 : 7.4,
    rollingDrag: 0.24,
    airDrag: 0.00008,
    maxSteerLow: sp.steer,
    maxSteerHigh: style === 'hypercar' || style === 'supercar' ? 0.048 : 0.055,
    steerRate: style === 'supercar' || style === 'hypercar' ? 2.95 : 2.65,
    steerReturnRate: 4.2,
    lateralGrip: 8.2 * sp.grip + tierIdx * 0.55,
    handbrakeGrip: 1.55,
    maxLatAccel: (9.4 * sp.grip + tierIdx * 1.05),
    handbrakeYawBoost: 0.9,
    gears,
    idleRpm: 850,
    redlineRpm: TIER_REDLINE[tier] || 7200,
    shiftTime: tier === 'super' || tier === 'hyper' ? 0.09 : 0.12,
  };

  return {
    id,
    brand,
    model,
    fullName: `${brand} ${model}`,
    year,
    price,
    tier,
    style,
    paintDefault,
    badge: `${brand.toUpperCase()} · ${TIER_LABELS[tier].toUpperCase()}`,
    blurb: `${sp.label} · ${specs.engine} · ${specs.drivetrain}`,
    specs,
    physics,
  };
}

// ── Build the catalogue ───────────────────────────────────────────────────────

const list = [BMW_M4, BMW_M2_RACING];
const seen = new Set(list.map((car) => car.id));

for (const [brand, rows] of Object.entries(MODEL_ROWS)) {
  rows.forEach((row, index) => {
    const car = makeGenericCar(brand, row, index);
    if (seen.has(car.id)) car.id = `${car.id}_${car.year}`;
    seen.add(car.id);
    list.push(car);
  });
}

export const CAR_LIST = Object.freeze(list);
export const CARS = Object.fromEntries(CAR_LIST.map((car) => [car.id, car]));
export const BRANDS = [...new Set(CAR_LIST.map((car) => car.brand))];
export const CORE_BRANDS = ['Toyota', 'BMW', 'Ferrari', 'Lamborghini', 'Mercedes-AMG'];
export const STARTER_CAR_IDS = ['bmw_m4', 'bmw_m2_racing'];
export const DEFAULT_CAR_ID = BMW_M4.id;

export function getCar(carId) {
  return CARS[carId] || BMW_M4;
}

export function getAllCars() {
  return CAR_LIST;
}

export function isSpecialAssetCar(car) {
  return Boolean(car && car.assetUrl);
}

// Derived at module load so any future row that accidentally beats the SVJ can
// be caught quickly in development and tests.
export function fastestStockCar() {
  return CAR_LIST.reduce((best, car) => (car.specs.topSpeedMph > best.specs.topSpeedMph ? car : best), CAR_LIST[0]);
}

// ── Existing camera API (kept for compatibility) ───────────────────────────────

export const CAMERA_MODES = ['chase', 'close', 'bumper'];
export const CAMERA_LABELS = {
  chase: 'Chase',
  close: 'Close chase',
  bumper: 'Bumper',
};
