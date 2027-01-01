//! A test: the structure moves in time under its loads, breaks where it is overloaded, and is
//! recorded for playback. `docs/tech/collapse.md` explains the method.

use bh_fea::{Loads, MaterialPoint, Motion, MotionError, Shearing, Strength, Vec2, Yielding};
use bh_model::{Site, Structure};

use crate::SimError;
use crate::build::{Parts, build};
use crate::forces::{OutsideForce, Pieces, from_ground};
use crate::land::Land;
use crate::landing::Landing;
use crate::results::{
    AnalysisMesh, AnalysisResult, PilingState, Share, SoilState, Stretch, TRIANGLES,
    can_ground_break, member_triangles, node_count, piling_nodes, pilings, read_pilings, read_soil,
    share_of_limit, soil,
};
use crate::surface::Ways;

/// Playback blends between frames, so it can look smoother than this.
pub const FRAMES_PER_SECOND: usize = 30;
/// Follows vibrations up to about 5 a second closely. Faster ones die away too soon.
const STEPS_PER_FRAME: usize = 4;
/// Seconds. Always the same, because the solver reuses its work between equal steps.
const STEP: f64 = 1.0 / (FRAMES_PER_SECOND * STEPS_PER_FRAME) as f64;
/// Seconds. PLACEHOLDER: damps like a welded steel bridge would, but is not tuned, and should
/// depend on the material.
const FRICTION_TIME: f64 = 0.002;
/// How much more stress a material takes as it gives way, as a share of its stiffness. PLACEHOLDER:
/// about right for steel. Much less would stretch it all at one place.
const HARDENING: f64 = 0.01;
/// The same for soil that slides, as a share of its strength. PLACEHOLDER: only enough to find a
/// balance.
const SOIL_HARDENING: f64 = 0.05;
/// Seconds over which weight comes on when the structure cannot rest: a part can swing,
/// buckles or tears off.
/// Letting go all at once would load it twice as hard.
const EASE_IN: f64 = 1.0;

/// Something that presses on the structure during a test, such as a vehicle.
pub trait LoadCase {
    /// The forces it applies at the end of the coming step, which is `time` seconds into the
    /// test. Called once for every step, in order.
    ///
    /// `structure` is as the last step left it. [`Motion::displacement_at`] and
    /// [`Motion::velocity_at`] say where its surface is and how fast it moves. A material point
    /// stays valid through every break. Stop pressing on what is falling, or it is thrown down.
    ///
    /// To find what is under a wheel, look through the elements of `structure.model().mesh`. Elements
    /// of members come first, in the order of the structure, then those of anchors.
    /// Forces hold for the whole step, so press with a weight rather than with a stiff spring,
    /// which could start to bounce harder and harder.
    fn forces(&mut self, structure: &Motion, time: f64) -> Vec<Force>;
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Force {
    pub at: MaterialPoint,
    /// Newtons, for the whole width of the structure.
    pub newtons: Vec2,
}

/// Nothing but the weight of the structure, which every test includes.
pub struct OwnWeightOnly;

impl LoadCase for OwnWeightOnly {
    fn forces(&mut self, _: &Motion, _: f64) -> Vec<Force> {
        Vec::new()
    }
}

/// One saved moment.
#[derive(Debug, Clone, PartialEq)]
pub struct Frame {
    /// Seconds since the test began.
    pub time: f64,
    /// Which mesh this is on, counted from the start of the test.
    pub mesh: usize,
    pub result: AnalysisResult,
}

/// The next part of a test. Frames are in time order and evenly spaced.
///
/// Where something breaks, a new mesh begins with an extra frame at the same moment as the last
/// on the old one, with all pieces still in place. So frames on one mesh can always be blended.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct Recording {
    /// Meshes that were not in earlier parts.
    pub meshes: Vec<AnalysisMesh>,
    pub frames: Vec<Frame>,
}

pub struct TestRun {
    motion: Motion,
    parts: Parts,
    strengths: Vec<Strength>,
    /// Nodes in the model before anything broke.
    original_nodes: usize,
    /// All of it, even while it comes on.
    weight: Loads,
    landing: Landing,
    pieces: Pieces,
    /// For the last mesh that was recorded.
    shown: Shown,
    /// Whether weight comes on over time, because the structure cannot rest.
    eases_in: bool,
    frames_done: usize,
    meshes_done: usize,
    last_frame: Option<Frame>,
    stuck: bool,
}

impl TestRun {
    /// Starts with the structure at rest under its own weight. Loose parts are not an error here:
    /// they start as built, and fall. If something buckles, tears off, or can swing from what holds
    /// it, everything starts as built.
    pub fn new(structure: &Structure, site: &Site, width: f64) -> Result<Self, SimError> {
        let (model, parts) = build(structure, site, width)?;
        let materials = parts.section_materials();
        let of_members = parts.member_sections();
        let densities = parts.section_densities();
        let mut strengths: Vec<Strength> = (materials.iter())
            .map(|m| Strength {
                tension: m.tensile_strength,
                compression: m.compressive_strength,
            })
            .collect();
        for (strength, material) in (strengths.iter_mut().zip(&materials)).skip(of_members.end) {
            if !can_ground_break(material) {
                *strength = Strength {
                    tension: f64::INFINITY,
                    compression: f64::INFINITY,
                };
            }
        }
        let original_nodes = model.mesh.nodes.len();
        let explain = |error| match error {
            MotionError::Model(error) => parts.explain(error),
            MotionError::NoRest | MotionError::Stuck => SimError::OutOfRange,
        };
        let mut motion = Motion::new(model, &densities, FRICTION_TIME).map_err(explain)?;
        // Nor does the ground give way like metal. Soil slides.
        for section in of_members {
            let material = &materials[section];
            if material.ductility > 0.0 {
                let yielding = Yielding {
                    stress: material.tensile_strength,
                    hardening: HARDENING * material.youngs_modulus,
                    stretch: material.ductility,
                };
                motion
                    .set_yielding(section, yielding)
                    .map_err(|error| parts.explain(error))?;
            }
        }
        for (section, material) in materials.iter().enumerate() {
            if let Some(strength) = material.slides_at {
                let shearing = Shearing {
                    strength,
                    hardening: SOIL_HARDENING * strength,
                };
                motion
                    .set_shearing(section, shearing)
                    .map_err(|error| parts.explain(error))?;
            }
        }
        let weight = parts.weight(motion.model());
        let eases_in = match motion.rest_except_loose(&weight) {
            Ok(()) => false,
            Err(MotionError::NoRest) => true,
            Err(error) => return Err(explain(error)),
        };
        let landing = Landing::new(site.floor);
        Ok(Self {
            landing,
            motion,
            parts,
            strengths,
            original_nodes,
            weight,
            // Replaced as soon as the first mesh is recorded.
            pieces: Pieces::default(),
            shown: Shown::default(),
            eases_in,
            frames_done: 0,
            meshes_done: 0,
            last_frame: None,
            stuck: false,
        })
    }

    /// The structure as it is now.
    pub fn structure(&self) -> &Motion {
        &self.motion
    }

    /// What vehicles can drive on.
    pub(crate) fn ways(&self) -> Ways {
        self.parts.ways()
    }

    /// Whether the simulation had to give up. No more frames will come.
    pub fn is_stuck(&self) -> bool {
        self.stuck
    }

    /// Carries on for this many frames and returns them. The first part also has the start.
    pub fn record(&mut self, frames: usize, load: &mut impl LoadCase) -> Recording {
        let mut recording = Recording::default();
        if self.last_frame.is_none() {
            self.begin_mesh(&mut recording);
            self.save(&mut recording);
        }
        for _ in 0..frames {
            if self.stuck {
                break;
            }
            let before = self.motion.model().mesh.nodes.len();
            if self.advance(load).is_err() {
                self.stuck = true;
                break;
            }
            self.frames_done += 1;
            if self.motion.model().mesh.nodes.len() > before {
                self.begin_mesh(&mut recording);
                recording.frames.extend(self.last_frame_on_new_mesh(before));
            }
            self.save(&mut recording);
        }
        recording
    }

    /// Moves on by one frame.
    fn advance(&mut self, load: &mut impl LoadCase) -> Result<(), MotionError> {
        for step in 1..=STEPS_PER_FRAME {
            let time = (self.frames_done * STEPS_PER_FRAME + step) as f64 * STEP;
            let mut loads = Loads::new(self.motion.model());
            loads
                .add(&self.weight, self.weight_share(time))
                .expect("both are for the structure as it is now");
            for Force { at, newtons } in load.forces(&self.motion, time) {
                loads
                    .point(self.motion.model(), at, newtons)
                    .expect("a load case presses on points of the structure it was given");
            }
            self.landing
                .catch(&mut self.motion, &self.parts, &self.weight, STEP);
            self.motion.step(&loads, STEP)?;
            self.landing.settle(&self.motion);
            self.motion.let_go();
            let landing = &self.landing;
            let broken = (self.motion).crack_unless(&self.strengths, |e| landing.spares(e))?;
            if broken > 0 {
                self.weight = self.parts.weight(self.motion.model());
            }
        }
        Ok(())
    }

    /// The ground as it is now, for what falls onto it. `None` where nothing lands.
    pub(crate) fn land(&mut self) -> Option<&Land> {
        (self.landing).land(&self.motion, &self.parts, &self.weight)
    }

    /// Whether the road at a place on this element has come down and lies on the ground.
    pub(crate) fn has_brought_down(&self, element: usize, at: Vec2) -> bool {
        self.landing.has_brought_down(&self.motion, element, at)
    }

    /// How much of its weight the structure feels, at a time in seconds.
    fn weight_share(&self, time: f64) -> f64 {
        if self.eases_in {
            (time / EASE_IN).min(1.0)
        } else {
            1.0
        }
    }

    fn now(&self) -> f64 {
        self.frames_done as f64 / FRAMES_PER_SECOND as f64
    }

    fn begin_mesh(&mut self, recording: &mut Recording) {
        self.shown = Shown::now(&self.motion, &self.parts, self.original_nodes);
        let mesh = self.mesh();
        self.pieces = Pieces::of(&mesh);
        recording.meshes.push(mesh);
        self.meshes_done += 1;
    }

    fn save(&mut self, recording: &mut Recording) {
        let frame = Frame {
            time: self.now(),
            mesh: self.meshes_done - 1,
            result: self.result(),
        };
        self.last_frame = Some(frame.clone());
        recording.frames.push(frame);
    }

    /// Nodes as built come first, then copies in the order they were made.
    fn mesh(&self) -> AnalysisMesh {
        let mesh = &self.motion.model().mesh;
        let mut numbers = vec![usize::MAX; mesh.nodes.len()];
        for (i, &node) in self.shown.members.iter().enumerate() {
            numbers[node] = i;
        }
        let number = |node: usize| numbers[node];
        let members = self.parts.members();
        let elements = members.last().map_or(0, |m| m.elements.end);
        AnalysisMesh {
            nodes: self.of_members(&mesh.nodes),
            triangles: mesh.elements[..elements]
                .iter()
                .flat_map(|e| TRIANGLES.map(|t| t.map(|i| number(e.nodes[i]))))
                .collect(),
            members: members.iter().map(|m| m.nodes.clone()).collect(),
            member_triangles: member_triangles(members),
            road: (self.parts.along_road(mesh).into_iter())
                .map(|nodes| nodes.map(number))
                .collect(),
            soil: read_soil(mesh, &self.parts),
            pilings: read_pilings(mesh, &self.parts, &self.shown.pilings),
        }
    }

    fn result(&self) -> AnalysisResult {
        let mut stress = vec![Share::default(); self.motion.displacements().len()];
        let of_members = self.parts.members().last().map_or(0, |m| m.elements.end);
        let is_shown_ground = |i: usize| {
            (soil(&self.parts).chain(pilings(&self.parts))).any(|part| part.elements.contains(&i))
        };
        let averages = (self.motion).average_stresses_of(|i| i < of_members || is_shown_ground(i));
        let strain: Vec<Stretch> = (self
            .motion
            .average_strains_of(|i| i < of_members)
            .into_iter())
        .map(Stretch::from)
        .collect();
        let elements = &self.motion.model().mesh.elements;
        for part in self.parts.members().iter().chain(pilings(&self.parts)) {
            for node in elements[part.elements.clone()].iter().flat_map(|e| e.nodes) {
                stress[node] = share_of_limit(&averages[node], &part.material);
            }
        }
        let displacements = self.of_members(self.motion.displacements());
        let slides = self.motion.slides();
        AnalysisResult {
            stress: self.of_members(&stress),
            strain: self.of_members(&strain),
            weights: self.weights(&displacements, self.now()),
            displacements,
            ground: from_ground(
                self.motion.model(),
                &self.parts,
                self.motion.displacements(),
                &self.motion.pushes(),
            ),
            bonds: (self.parts).bonds(self.motion.model(), &self.motion.bonds_used()),
            soil: soil(&self.parts)
                .flat_map(|part| {
                    part.nodes.clone().map(|node| SoilState {
                        displacement: self.motion.displacements()[node],
                        slid: slides[node],
                        stress: share_of_limit(&averages[node], &part.material),
                    })
                })
                .collect(),
            pilings: (self.shown.pilings.iter())
                .map(|&node| PilingState {
                    displacement: self.motion.displacements()[node],
                    stress: stress[node],
                })
                .collect(),
        }
    }

    /// The weight that each piece of the mesh as it is now feels, once its nodes have moved.
    fn weights(&self, displacements: &[Vec2], time: f64) -> Vec<OutsideForce> {
        let nodes = self.of_members(&self.motion.model().mesh.nodes);
        let weight = self.of_members(self.weight.at_nodes());
        let share = self.weight_share(time);
        let mut weights = self.pieces.weights(&nodes, displacements, &weight);
        for force in &mut weights {
            force.newtons = force.newtons.map(|v| share * v);
        }
        weights
    }

    /// The frame before a break, with values repeated for the nodes that the break added to the
    /// `before` that there were.
    fn last_frame_on_new_mesh(&self, before: usize) -> Option<Frame> {
        let last = self.last_frame.as_ref()?;
        // Where each was listed. Both lists are in the order of the nodes, and only get longer.
        let places = |nodes: &[usize]| -> Vec<usize> {
            (nodes.iter())
                .map(|&node| self.motion.node_among_first(before, node))
                .map(|node| nodes.binary_search(&node).expect("it is still listed"))
                .collect()
        };
        let sources = places(&self.shown.members);
        let displacements: Vec<Vec2> = (sources.iter())
            .map(|&n| last.result.displacements[n])
            .collect();
        Some(Frame {
            time: last.time,
            mesh: self.meshes_done - 1,
            result: AnalysisResult {
                stress: sources.iter().map(|&n| last.result.stress[n]).collect(),
                strain: sources.iter().map(|&n| last.result.strain[n]).collect(),
                weights: self.weights(&displacements, last.time),
                displacements,
                ground: last.result.ground.clone(),
                bonds: last.result.bonds.clone(),
                soil: last.result.soil.clone(),
                pilings: (places(&self.shown.pilings).iter())
                    .map(|&n| last.result.pilings[n])
                    .collect(),
            },
        })
    }

    /// Leaves out the values of anchors.
    fn of_members<T: Copy>(&self, values: &[T]) -> Vec<T> {
        self.shown
            .members
            .iter()
            .map(|&node| values[node])
            .collect()
    }
}

/// The nodes of the model that a recording has, as built and then copies in the order they were made.
#[derive(Default)]
struct Shown {
    members: Vec<usize>,
    pilings: Vec<usize>,
}

impl Shown {
    /// `original` is how many nodes there were before anything broke.
    fn now(motion: &Motion, parts: &Parts, original: usize) -> Self {
        let of_members = node_count(parts.members());
        let mut shown = Self {
            members: (0..of_members).collect(),
            pilings: piling_nodes(parts).collect(),
        };
        for copy in original..motion.displacements().len() {
            if motion.node_among_first(original, copy) < of_members {
                shown.members.push(copy);
            } else {
                shown.pilings.push(copy);
            }
        }
        shown
    }
}
