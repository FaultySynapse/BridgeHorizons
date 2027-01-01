import type { Handbook, JointType, MaterialEntry, MaterialId } from '../engine';
import { JOINT_NAMES } from './controls/joint-controls';
import { MATERIAL_NAMES } from './controls/style-pickers';
import { TOOLS } from './controls/tool-bar';
import { formatLength, formatNumber, formatRate } from './format';
import type { IconName } from './icons';

/** What the manual says. Numbers come from the core, so only the words here can be out of date. */

export interface ToolEntry {
  icon: IconName;
  name: string;
  text: string;
}

const TOOL_TEXTS: Record<keyof typeof TOOLS, string> = {
  build:
    'Adds a member. Drag from its start to its end, or press one and then the other. It is then selected, so that you can shape it.',
  joint:
    'Changes how members hold on to each other, and to the ground. Press a joint and pick its type. With Paint on, drag over many to change them at once.',
  shape:
    'Places a circle, oval or polygon. A circle works as a pin: what it goes through can turn around it.',
  pattern:
    'Makes many members at once, such as a truss or a row of posts. Drag from corner to corner, or press two members to fill the space between them. Copies repeats members along a line.',
  trim: 'Cuts away a part of a member, up to where it crosses others. Press the part again to bring it back. What is cut away weighs and costs nothing.',
  select: 'Selects many members. Paint over them, then delete them all or change their material.',
  load: 'Puts test loads on the bridge while you build. Press to place one, and drag it along. Switch on Stress, Strain, Movement or Forces to see what they do. They cost nothing and are not there in Test.',
};

export const TOOL_ENTRIES: readonly ToolEntry[] = (
  Object.keys(TOOL_TEXTS) as (keyof typeof TOOLS)[]
).map((id) => ({ ...TOOLS[id], text: TOOL_TEXTS[id] }));

/** What changes the selected member, by the names that its controls show. */
export const MEMBER_ENTRIES: readonly ToolEntry[] = [
  {
    icon: 'build',
    name: 'Drag the member',
    text: 'Bends it where you drag, and its ends make it longer. Press one of its points for a small menu that changes only that point.',
  },
  {
    icon: 'smooth',
    name: 'Curve',
    text: 'Straight has a corner at each point. Smooth runs through them without corners.',
  },
  { icon: 'steel', name: 'Material', text: 'What it is made of. See the page about materials.' },
  {
    icon: 'thickness',
    name: 'Above, middle or below',
    text: 'Which side of the line through its points the thickness lies on. With a deck below its line, making it thicker does not raise the road. On a steep member it says left and right.',
  },
  {
    icon: 'up-down',
    name: 'Height',
    text: 'How thick it is. Press minus or plus, or hold the button and drag up or down.',
  },
  {
    icon: 'arch',
    name: 'Arch',
    text: 'Hold and drag to make the ends thicker or thinner than the middle.',
  },
  {
    icon: 'profile',
    name: 'Profile',
    text: 'Fills in the thickness along it: constant, tapered or arched. You can still change it afterwards.',
  },
  { icon: 'move', name: 'Move', text: 'Hold and drag to shift all of it in small steps.' },
  {
    icon: 'road',
    name: 'Road',
    text: 'Vehicles drive on it. The surface is free, but adds weight. If you mark none, the game picks a road.',
  },
  {
    icon: 'grid',
    name: 'Grid',
    text: 'What points snap to. On Auto it gets finer as you zoom in. Or pick how fine it is at any zoom.',
  },
  { icon: 'bin', name: 'Delete', text: 'Removes it. Undo brings it back.' },
  {
    icon: 'shape',
    name: 'Circles and other shapes',
    text: 'Drag a shape, or the centre of a circle, to move it, and its dot to change its size or width. The ends of a shape scale and turn it. Shapes have no curve, arch or profile, and a circle cannot be road.',
  },
];

const MATERIAL_TEXTS: Record<MaterialId, string> = {
  steel:
    'Strong and stiff both ways. It stretches before it breaks, so that other parts can take over.',
  concrete: 'Cheap, and strong when it is pushed. It cracks early when it is pulled or bent.',
  timber: 'Light, and as strong pulled as pushed. It bends the most, and snaps at once.',
  cable:
    'Holds the most when it is pulled. It goes slack when it is pushed, unless it is a circle or another shape. It snaps at once.',
  soil: 'Firm, wet clay.',
  silt: 'Soft mud, as rivers leave it. A heavy pier needs a wide foot on it, or has to reach through it.',
  rock: 'Stronger than concrete in every way.',
};

export interface MaterialText {
  id: MaterialId;
  name: string;
  text: string;
}

const describeMaterial = ({ id }: MaterialEntry): MaterialText => ({
  id,
  name: MATERIAL_NAMES[id],
  text: MATERIAL_TEXTS[id],
});

function describeGround({
  id,
  slidesAt,
  density,
  tensileStrength,
  compressiveStrength,
}: MaterialEntry) {
  const limit =
    slidesAt === null
      ? `It takes ${mega(tensileStrength)} MPa when it is pulled and ${mega(compressiveStrength)} MPa when it is pushed`
      : `It slides along itself at ${formatNumber(slidesAt / 1e3)} kPa, which is a sideways pull of about ${tenths(tonnesPerSquareMetre(slidesAt))} tonnes on each square metre`;
  return `${MATERIAL_TEXTS[id]} ${limit}, and weighs ${formatNumber(density)} kg/m³.`;
}

/** One line of the table that compares materials. */
export interface Property {
  name: string;
  unit: string;
  /** What the number means, in everyday terms. */
  meaning: string;
  /** For each material, in the same order. */
  values: string[];
}

export interface MaterialsText {
  /** What can be built with. */
  materials: MaterialText[];
  properties: Property[];
  /** What only the ground is made of. */
  ground: MaterialText[];
}

/** `width` is that of the structure in metres. */
export function describeMaterials({ materials, ground }: Handbook, width: number): MaterialsText {
  const row = (
    name: string,
    unit: string,
    meaning: string,
    value: (material: MaterialEntry) => string,
  ) => ({ name, unit, meaning, values: materials.map(value) });
  const beam = formatNumber(10 * 0.5 * width);
  return {
    materials: materials.map(describeMaterial),
    properties: [
      row(
        'Price',
        '$/m³',
        `What a block of 1 m by 1 m by 1 m costs. A beam 10 m long and 0.5 m high is ${beam} of those.`,
        ({ costPerVolume }) => formatNumber(costPerVolume),
      ),
      row(
        'Weight for its size',
        'kg/m³',
        'How heavy such a block is. Water is 1,000, so what has less would float. A heavy bridge uses up strength just to carry itself.',
        ({ density }) => formatNumber(density),
      ),
      row(
        'Strength when pulled',
        'MPa',
        'How hard it can be pulled before it gives way. For each MPa, a bar 10 cm by 10 cm thick can hold up about 1 tonne. The underside of a beam that sags is pulled.',
        ({ tensileStrength }) => mega(tensileStrength),
      ),
      row(
        'Strength when pushed',
        'MPa',
        'How hard it can be squeezed before it gives way. For each MPa, a short post 10 cm by 10 cm thick can carry about 1 tonne. A long, thin one bends aside and fails sooner. Arches and posts are pushed. Slack means that it only holds when pulled.',
        ({ onlyPulls, compressiveStrength }) => (onlyPulls ? 'Slack' : mega(compressiveStrength)),
      ),
      row(
        'Stiffness',
        'GPa',
        'How little it gives under a load. With twice the number, the same beam sags half as far under the same load. Stiff is not the same as strong, but a stiff post can be longer before it bends aside.',
        ({ youngsModulus }) => formatNumber(youngsModulus / 1e9),
      ),
      row(
        'Lasting stretch before it breaks',
        '% of its length',
        'How far it stretches for good, like a paper clip that is bent, before it tears. That gives other parts time to take over. None means that it snaps at once, like chalk.',
        ({ ductility }) => (ductility > 0 ? formatNumber(100 * ductility) : 'None'),
      ),
    ],
    ground: ground.map((material) => ({
      ...describeMaterial(material),
      text: describeGround(material),
    })),
  };
}

/** Such as "steel, timber and cable". */
export function listMaterials(ids: readonly MaterialId[]): string {
  const names = ids.map((id) => MATERIAL_NAMES[id].toLowerCase());
  const last = names.pop() ?? '';
  return names.length > 0 ? `${names.join(', ')} and ${last}` : last;
}

export interface Fact {
  name: string;
  value: string;
  /** What the value means, in everyday terms, if it needs that. */
  meaning?: string;
}

export interface JointText {
  name: string;
  text: string;
  facts: Fact[];
}

type JointId = JointType['type'];

const JOINT_TEXTS: Record<JointId, string> = {
  merged:
    'The two become one solid piece. Where they overlap you pay for the material once. Members of the same material start out like this.',
  bolted:
    'Both stay whole, and you pay for both. A larger overlap holds more. Members of different materials start out like this.',
  glued:
    'One is cut back to the edge of the other and glued along it. Swap changes which one is cut. The glue can peel off bit by bit.',
  slide:
    'One is cut back to the edge of the other, and Swap changes which one. They push on each other, but slide without friction and can lift off. What a circle goes through starts out like this.',
  separate: 'They pass each other as if the other was not there.',
};

const JOINT_PAIRS: Record<JointId, string> = {
  merged: 'The same material',
  bolted: 'Any but timber with timber',
  glued: 'Any',
  slide: 'Any',
  separate: 'Any. With the ground, only where a circle holds the member',
};

/** `width` is that of the structure in metres. Prices go by the area of a joint, seen from the side. */
export function describeJoints(book: Handbook, width: number): JointText[] {
  const overlap = formatLength(book.fullStrengthOverlap);
  // It has no such strength in the table, because it goes slack.
  const cable = book.materials.find(({ onlyPulls }) => onlyPulls);
  const counted = cable ? `. A cable counts as ${mega(cable.compressiveStrength)} MPa` : '';
  const strengths: Record<JointId, string> = {
    merged: 'As strong as the material',
    bolted: `With an overlap of ${overlap}, about as much as the weaker of the two takes when pushed${counted}`,
    glued: `${mega(book.glueStrength)} MPa along the edge`,
    slide: 'Only pushes',
    separate: 'Nothing',
  };
  const meanings: Partial<Record<JointId, string>> = {
    bolted:
      'There are bolts all over the overlap, so a larger one holds more. Its ends take the most and let go first, so making a long one even longer helps less and less.',
    glued:
      'For each MPa, a glued patch of 10 cm by 10 cm can hold about 1 tonne. A longer edge holds more.',
  };
  return book.joints.map(({ joint: { type }, costPerVolume, isAvailable }) => ({
    name: JOINT_NAMES[type],
    text: JOINT_TEXTS[type],
    facts: [
      { name: 'Holds', value: strengths[type], meaning: meanings[type] },
      { name: 'Between', value: JOINT_PAIRS[type] },
      priceOf(costPerVolume * width, isAvailable),
    ],
  }));
}

function priceOf(rate: number, isAvailable: boolean): Fact {
  const name = 'Price';
  if (!isAvailable) return { name, value: 'Not available here' };
  if (rate === 0) return { name, value: 'Free' };
  return {
    name,
    value: formatRate(rate, 'm²'),
    meaning: 'It goes by the area that the two share, as you see it from the side.',
  };
}

/** How joints with the ground differ. */
export function describeGroundJoints({ anchorBoltStrength }: Handbook): string[] {
  return [
    `On hard ground, such as a piling, a bolted member lies in a seat that bears any push. Anchor bolts keep it from lifting off and sliding, with ${mega(anchorBoltStrength)} MPa along the seat. That is about ${formatNumber(Math.round(tonnesPerSquareMetre(anchorBoltStrength) / 100))} tonnes for each patch of 10 cm by 10 cm. A larger seat holds more.`,
    'Nothing can be bolted to soil or silt. A member in them starts out glued, which holds as much as the ground there can take itself.',
  ];
}

/** The mass whose weight presses as hard. */
const tonnesPerSquareMetre = (pascal: number) => pascal / 9810;

const tenths = (value: number) => formatNumber(Math.round(10 * value) / 10);

const mega = (pascal: number) => formatNumber(pascal / 1e6);
