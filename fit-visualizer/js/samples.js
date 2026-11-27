/* Sample body profiles and graded garments to start from. All values in cm. */
(function (root) {
  const row = (sizes, values) => Object.fromEntries(sizes.map((s, i) => [s, values[i]]));

  const TOP_SIZES = ['XS', 'S', 'M', 'L', 'XL', 'XXL'];
  const HOODIE_SIZES = ['XS', 'S', 'M', 'L', 'XL'];
  const PANTS_SIZES = ['XS', 'S', 'M', 'L', 'XL'];

  const bodies = [
    {
      id: 'b-womens-10',
      name: 'Womens UK 10',
      figure: 'womens',
      look: { tone: 'light' },
      m: { height: 168, chest: 89, waist: 72, hip: 97, shoulder: 38, neck: 34, arm: 58, bicep: 27, wrist: 15.5, inseam: 77, thigh: 56, knee: 37, calf: 35, ankle: 22 },
    },
    {
      id: 'b-mens-m',
      name: 'Mens M',
      figure: 'mens',
      look: { tone: 'medium' },
      m: { height: 178, chest: 98, waist: 84, hip: 99, shoulder: 45, neck: 39, arm: 63, bicep: 31, wrist: 17, inseam: 81, thigh: 56, knee: 39, calf: 38, ankle: 23 },
    },
    {
      id: 'b-mens-xl-athletic',
      name: 'Mens XL athletic',
      figure: 'mens',
      look: { tone: 'deep' },
      m: { height: 185, chest: 114, waist: 94, hip: 106, shoulder: 50, neck: 43, arm: 66, bicep: 38, wrist: 18.5, inseam: 84, thigh: 63, knee: 42, calf: 41, ankle: 25 },
    },
    {
      id: 'b-womens-16',
      name: 'Womens UK 16 curvy',
      figure: 'womens',
      look: { tone: 'tan' },
      m: { height: 163, chest: 106, waist: 88, hip: 116, shoulder: 40, neck: 37, arm: 57, bicep: 34, wrist: 17, inseam: 74, thigh: 68, knee: 42, calf: 40, ankle: 24 },
    },
    {
      id: 'b-petite',
      name: 'Petite UK 8',
      figure: 'womens',
      look: { tone: 'porcelain' },
      m: { height: 155, chest: 84, waist: 66, hip: 90, shoulder: 36, neck: 32, arm: 53, bicep: 25, wrist: 14.5, inseam: 70, thigh: 52, knee: 35, calf: 33, ankle: 21 },
    },
  ];

  const garments = [
    {
      id: 'g-tee',
      name: 'Classic tee',
      type: 'top',
      intent: 'regular',
      stretch: 5,
      drape: 0.35,
      color: '#6B1E2A',
      sizes: TOP_SIZES,
      spec: {
        length: row(TOP_SIZES, [66, 68, 70, 72, 74, 76]),
        chest: row(TOP_SIZES, [47, 50, 53, 56, 59, 62]),
        waist: row(TOP_SIZES, [null, null, null, null, null, null]),
        hem: row(TOP_SIZES, [47, 50, 53, 56, 59, 62]),
        shoulder: row(TOP_SIZES, [41, 43, 45, 47, 49, 51]),
        armhole: row(TOP_SIZES, [21, 22, 23, 24, 25, 26]),
        sleeve: row(TOP_SIZES, [19, 20, 21, 22, 23, 24]),
        bicep: row(TOP_SIZES, [17, 18, 19, 20, 21, 22]),
        opening: row(TOP_SIZES, [15.5, 16.5, 17.5, 18.5, 19.5, 20.5]),
        neck: row(TOP_SIZES, [17, 17.5, 18, 18.5, 19, 19.5]),
        neckDrop: row(TOP_SIZES, [9, 9, 9.5, 9.5, 10, 10]),
      },
      photo: null,
    },
    {
      id: 'g-hoodie',
      name: 'Oversized hoodie',
      type: 'top',
      intent: 'oversized',
      stretch: 0,
      drape: 0.6,
      color: '#4A5240',
      sizes: HOODIE_SIZES,
      spec: {
        length: row(HOODIE_SIZES, [68, 70, 72, 74, 76]),
        chest: row(HOODIE_SIZES, [60, 63, 66, 69, 72]),
        waist: row(HOODIE_SIZES, [null, null, null, null, null]),
        hem: row(HOODIE_SIZES, [50, 53, 56, 59, 62]),
        shoulder: row(HOODIE_SIZES, [56, 58, 60, 62, 64]),
        armhole: row(HOODIE_SIZES, [26, 27, 28, 29, 30]),
        sleeve: row(HOODIE_SIZES, [54, 55, 56, 57, 58]),
        bicep: row(HOODIE_SIZES, [23, 24, 25, 26, 27]),
        opening: row(HOODIE_SIZES, [10, 10, 10.5, 10.5, 11]),
        neck: row(HOODIE_SIZES, [20, 20.5, 21, 21.5, 22]),
        neckDrop: row(HOODIE_SIZES, [8, 8, 8.5, 8.5, 9]),
      },
      photo: null,
    },
    {
      id: 'g-trouser',
      name: 'Straight trouser',
      type: 'pants',
      intent: 'regular',
      stretch: 2,
      drape: 0.6,
      color: '#2E3440',
      sizes: PANTS_SIZES,
      spec: {
        waist: row(PANTS_SIZES, [36.5, 39, 42, 45, 48]),
        hip: row(PANTS_SIZES, [48, 50.5, 53, 55.5, 58.5]),
        rise: row(PANTS_SIZES, [26, 26.5, 27, 27.5, 28]),
        inseam: row(PANTS_SIZES, [78, 79, 80, 81, 82]),
        thigh: row(PANTS_SIZES, [30, 31.5, 33, 34.5, 36]),
        knee: row(PANTS_SIZES, [22, 23, 24, 25, 26]),
        opening: row(PANTS_SIZES, [19, 19.5, 20, 20.5, 21]),
      },
      photo: null,
    },
  ];

  const api = { bodies, garments };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FitSamples = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
