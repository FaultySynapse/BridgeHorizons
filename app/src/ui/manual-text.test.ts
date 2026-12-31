import { expect, test } from 'vitest';
import type { Handbook } from '../engine';
import {
  describeGroundJoints,
  describeJoints,
  describeMaterials,
  listMaterials,
} from './manual-text';

const material = {
  density: 2000,
  youngsModulus: 50e9,
  poissonRatio: 0.3,
  tensileStrength: 4e6,
  compressiveStrength: 1200e6,
  onlyPulls: false,
  ductility: 0,
  slidesAt: null,
  costPerVolume: 1500,
};
const book: Handbook = {
  materials: [
    { ...material, id: 'steel', ductility: 0.07 },
    { ...material, id: 'cable', onlyPulls: true },
  ],
  ground: [
    { ...material, id: 'soil', slidesAt: 15e3 },
    { ...material, id: 'rock' },
  ],
  joints: [
    { joint: { type: 'bolted' }, costPerVolume: 100, isAvailable: true },
    { joint: { type: 'glued', kept: null }, costPerVolume: 100, isAvailable: true },
    { joint: { type: 'merged' }, costPerVolume: 100, isAvailable: false },
    { joint: { type: 'separate' }, costPerVolume: 0, isAvailable: true },
  ],
  glueStrength: 7e6,
  anchorBoltStrength: 3e6,
  fullStrengthOverlap: 0.25,
};

test('compares what can be built with, and keeps soil apart', () => {
  const { materials, properties, ground } = describeMaterials(book, 2);
  expect(materials.map(({ name }) => name)).toEqual(['Steel', 'Cable']);
  const values = Object.fromEntries(properties.map(({ name, values }) => [name, values]));
  expect(values).toEqual({
    Price: ['1,500', '1,500'],
    'Weight for its size': ['2,000', '2,000'],
    'Strength when pulled': ['4', '4'],
    // A cable has a number for this in the core, but goes slack.
    'Strength when pushed': ['1,200', 'Slack'],
    Stiffness: ['50', '50'],
    'Lasting stretch before it breaks': ['7', 'None'],
  });
  expect(properties[0]?.meaning).toContain('0.5 m high is 10 of those');
  expect(ground.map(({ name }) => name)).toEqual(['Soil', 'Rock']);
  expect(ground[1]?.text).toContain('takes 4 MPa when it is pulled and 1,200 MPa');
  expect(ground[0]?.text).toContain(
    'slides along itself at 15 kPa, which is a sideways pull of about 1.5 tonnes on each square metre, and weighs 2,000 kg/m³',
  );
});

test('gives the strength and the price of each joint, by the area seen from the side', () => {
  const joints = describeJoints(book, 2);
  const facts = joints.map(({ name, facts }) => [
    name,
    Object.fromEntries(facts.map(({ name, value }) => [name, value])),
  ]);
  expect(facts).toMatchObject([
    [
      'Bolted',
      {
        Holds: expect.stringMatching(/overlap of 0.25 m.* A cable counts as 1,200 MPa/),
        Price: '$200/m²',
      },
    ],
    ['Glued', { Holds: '7 MPa along the edge', Price: '$200/m²' }],
    ['Merged', { Price: 'Not available here' }],
    ['No interaction', { Price: 'Free' }],
  ]);
  expect(describeGroundJoints(book)[0]).toContain('3 MPa along the seat. That is about 3 tonnes');
});

test('lists materials in words', () => {
  expect(listMaterials(['steel'])).toBe('steel');
  expect(listMaterials(['concrete', 'steel', 'timber'])).toBe('concrete, steel and timber');
});
