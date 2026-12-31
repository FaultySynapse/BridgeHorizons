use std::collections::BTreeMap;

use serde::Serialize;

use crate::joint::{areas_given_up, bodies};
use crate::{Joint, JointKind, JointType, MaterialId, ModelError, Site, Structure, Supply, joints};

/// What a line of the breakdown is for.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum CostItem {
    /// All of one material, in cubic metres.
    Material { material: MaterialId },
    /// Joints, in square metres seen from the side. All of one type, or of every type if it is left
    /// out.
    Joints { joint: Option<JointKind> },
}

/// One thing that the player pays for: an amount at a rate.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct CostLine {
    pub item: CostItem,
    pub amount: f64,
    /// Game currency for each unit of the amount.
    pub rate: f64,
    /// Game currency
    pub cost: f64,
}

impl CostLine {
    fn new(item: CostItem, amount: f64, rate: f64) -> Self {
        Self {
            item,
            amount,
            rate,
            cost: amount * rate,
        }
    }
}

/// What a structure costs, and what for.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct CostBreakdown {
    /// The sum of the lines. Game currency
    pub total: f64,
    /// The materials in a fixed order, then joints. What is free or not used has no line.
    pub lines: Vec<CostLine>,
}

/// What a structure costs: each member's volume times its material's cost per volume, and a price
/// for the area of each joint, including those with the ground. Material that members do not both
/// keep is paid once. The prices are those of the site's [`Supply`](crate::Supply).
///
/// PLACEHOLDER: what is trimmed is free (#165).
///
/// `width` is the out-of-plane size of the structure in metres.
pub fn cost_breakdown(
    structure: &Structure,
    site: &Site,
    width: f64,
) -> Result<CostBreakdown, ModelError> {
    if !(width.is_finite() && width > 0.0) {
        return Err(ModelError::InvalidWidth);
    }
    let joints = joints(structure, site)?;
    let gone = areas_given_up(&joints, structure.members.len());
    let bodies = bodies(structure, site)?;
    let mut volumes: BTreeMap<MaterialId, f64> = BTreeMap::new();
    for (body, gone) in bodies.iter().zip(&gone) {
        // It cannot be less than nothing, up to rounding.
        *volumes.entry(body.material).or_default() += (body.area() - gone).max(0.0) * width;
    }
    let mut lines: Vec<CostLine> = (volumes.into_iter())
        .map(|(material, volume)| {
            let rate = site.supply.material_price(material);
            CostLine::new(CostItem::Material { material }, volume, rate)
        })
        .collect();
    lines.extend(joint_lines(&joints, &site.supply, width));
    lines.retain(|line| line.cost > 0.0);
    // Not `sum`, which gives -0 for an empty structure.
    let total = lines.iter().fold(0.0, |total, line| total + line.cost);
    Ok(CostBreakdown { total, lines })
}

/// One line for all joints, or one for each type if the site changes the price of any or their rates
/// differ anyway, so that the player sees which it is.
fn joint_lines(joints: &[Joint], supply: &Supply, width: f64) -> Vec<CostLine> {
    let rate_of = |joint: &Joint| joint.cost_per_area(width, supply);
    // Members that ignore each other pay nothing for it.
    let paid = || joints.iter().filter(|j| j.joint != JointType::Separate);
    let names_types = supply.changes_joint_prices()
        || paid()
            .zip(paid().skip(1))
            .any(|(a, b)| rate_of(a) != rate_of(b));
    let mut by_type: BTreeMap<Option<JointKind>, CostLine> = BTreeMap::new();
    for joint in paid() {
        let kind = names_types.then(|| joint.joint.kind());
        let (item, rate) = (CostItem::Joints { joint: kind }, rate_of(joint));
        let line = (by_type.entry(kind)).or_insert_with(|| CostLine::new(item, 0.0, rate));
        *line = CostLine::new(item, line.amount + joint.region.area(), rate);
    }
    by_type.into_values().collect()
}

/// The total of the [`cost_breakdown`].
pub fn structure_cost(structure: &Structure, site: &Site, width: f64) -> Result<f64, ModelError> {
    Ok(cost_breakdown(structure, site, width)?.total)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        Anchor, CurveType, JointSetting, JointType, Member, PartId, Placement, Point, Station,
    };

    fn beam(material: MaterialId) -> Member {
        beam_at(material, 0.0)
    }

    fn beam_at(material: MaterialId, y: f64) -> Member {
        let station = |x| Station {
            position: Point { x, y },
            height: 0.5,
        };
        Member {
            road: false,
            placement: Placement::default(),
            material,
            curve: CurveType::Straight,
            stations: vec![station(0.0), station(10.0)],
        }
    }

    #[test]
    fn cost_is_volume_times_unit_cost_summed_over_members() {
        let concrete = beam_at(MaterialId::Concrete, 3.0);
        let structure = Structure::from(vec![beam(MaterialId::Steel), concrete]);
        let volume = 10.0 * 0.5 * 4.0;
        let expected = volume
            * (MaterialId::Steel.properties().cost_per_volume
                + MaterialId::Concrete.properties().cost_per_volume);
        assert!(
            (structure_cost(&structure, &Site::default(), 4.0).unwrap() - expected).abs() < 1e-9
        );
    }

    #[test]
    fn the_breakdown_has_a_line_for_each_material_and_one_for_all_joints() {
        // Two of steel cross one of timber and ignore each other, 0.5 m thick and 10 m long.
        let mut upright = beam(MaterialId::Timber);
        for (station, y) in upright.stations.iter_mut().zip([-5.0, 5.0]) {
            station.position = Point { x: 5.0, y };
        }
        let steel = |y| beam_at(MaterialId::Steel, y);
        let mut structure = Structure::from(vec![upright, steel(0.0), steel(0.25)]);
        structure.joints = vec![JointSetting {
            between: [PartId::Member(1), PartId::Member(2)],
            near: Point { x: 5.0, y: 0.0 },
            joint: JointType::Separate,
        }];
        let bill = cost_breakdown(&structure, &Site::default(), 4.0).unwrap();
        let material = |material| CostItem::Material { material };
        let expected = [
            (material(MaterialId::Steel), 40.0, 1000.0),
            (material(MaterialId::Timber), 20.0, 200.0),
            (CostItem::Joints { joint: None }, 0.5, 500.0),
        ];
        assert_eq!(bill.lines.len(), expected.len(), "{bill:?}");
        for (line, (item, amount, rate)) in bill.lines.iter().zip(expected) {
            assert_eq!((line.item, line.rate), (item, rate));
            assert!((line.amount - amount).abs() < 1e-6, "{line:?}");
            assert!((line.cost - amount * rate).abs() < 1e-3, "{line:?}");
        }
        assert!((bill.total - 44_250.0).abs() < 1e-3);
    }

    #[test]
    fn joints_have_a_line_for_each_type_where_a_site_changes_a_price() {
        // Steel on concrete ground is bolted, and merged where it crosses more steel above it.
        let mut upright = beam(MaterialId::Steel);
        for (station, y) in upright.stations.iter_mut().zip([-0.25, 9.75]) {
            station.position = Point { x: 5.0, y };
        }
        let structure = Structure::from(vec![beam(MaterialId::Steel), upright]);
        let mut site = Site {
            anchors: vec![Anchor {
                body: beam_at(MaterialId::Concrete, -0.4),
                goes_on: None,
            }],
            ..Site::default()
        };
        let joint_lines = |site: &Site| -> Vec<(Option<JointKind>, f64, f64)> {
            (cost_breakdown(&structure, site, 4.0).unwrap().lines.iter())
                .filter_map(|line| match line.item {
                    CostItem::Joints { joint } => Some((joint, line.amount, line.rate)),
                    CostItem::Material { .. } => None,
                })
                .collect()
        };
        // The upright is half a metre wide. It reaches from 0.25 m below the middle of the steel, so
        // through all of it, and as deep into the ground as the steel is, 0.1 m.
        let (merged, bolted) = (0.5 * 0.5, 0.1 * 10.0 + 0.1 * 0.5);
        let check = |site: &Site, expected: &[(Option<JointKind>, f64, f64)]| {
            let lines = joint_lines(site);
            assert_eq!(lines.len(), expected.len(), "{lines:?}");
            for (line, wanted) in lines.iter().zip(expected) {
                assert_eq!((line.0, line.2), (wanted.0, wanted.2));
                assert!((line.1 - wanted.1).abs() < 1e-6, "{line:?}");
            }
        };
        check(&site, &[(None, merged + bolted, 500.0)]);
        site.supply.joints.insert(JointKind::Bolted, 3.0);
        let bolts = (Some(JointKind::Bolted), bolted, 1500.0);
        check(&site, &[(Some(JointKind::Merged), merged, 500.0), bolts]);
    }

    #[test]
    fn a_road_surface_is_free() {
        let mut structure = Structure::from(vec![beam(MaterialId::Steel)]);
        let cost =
            |structure: &Structure| structure_cost(structure, &Site::default(), 4.0).unwrap();
        let bare = cost(&structure);
        structure.members[0].road = true;
        assert_eq!(cost(&structure), bare);
    }

    #[test]
    fn each_joint_adds_a_price_for_the_area_it_covers() {
        let cost =
            |structure: &Structure, site: &Site| structure_cost(structure, site, 4.0).unwrap();
        let (open, ground) = (
            Site::default(),
            Site {
                anchors: vec![Anchor {
                    body: beam(MaterialId::Concrete),
                    goes_on: None,
                }],
                ..Site::default()
            },
        );
        let one = Structure::from(vec![beam(MaterialId::Steel)]);
        let mut two = Structure::from(vec![beam(MaterialId::Steel), beam(MaterialId::Steel)]);
        let steel = cost(&one, &open);
        // All of them cover the whole beam.
        let covered = 125.0 * 10.0 * 0.5 * 4.0;
        assert!((cost(&one, &ground) - steel - covered).abs() < 1e-6);
        // The second lies in the first, so all of its material is there already.
        assert!((cost(&two, &ground) - steel - 3.0 * covered).abs() < 1e-6);
        two.joints = vec![JointSetting {
            between: [PartId::Member(0), PartId::Member(1)],
            near: Point { x: 5.0, y: 0.0 },
            joint: JointType::Bolted,
        }];
        assert!((cost(&two, &open) - 2.0 * steel - covered).abs() < 1e-6);
        two.joints[0].joint = JointType::Separate;
        assert!((cost(&two, &open) - 2.0 * steel).abs() < 1e-9);
        // Half as much overlap costs half as much, and it does not matter that only one is kept there.
        for station in &mut two.members[1].stations {
            station.position.x += 5.0;
        }
        two.joints[0].near = Point { x: 7.5, y: 0.0 };
        for joint in [
            JointType::Bolted,
            JointType::Slide { kept: None },
            JointType::Glued { kept: None },
        ] {
            two.joints[0].joint = joint;
            let kept_twice = if joint == JointType::Bolted { 2.0 } else { 1.5 };
            let expected = kept_twice * steel + covered / 2.0;
            assert!((cost(&two, &open) - expected).abs() < 1e-6, "{joint:?}");
        }
    }

    #[test]
    fn a_site_can_have_prices_of_its_own() {
        let mut site = Site {
            anchors: vec![Anchor {
                body: beam(MaterialId::Concrete),
                goes_on: None,
            }],
            ..Site::default()
        };
        let other = beam_at(MaterialId::Timber, 3.0);
        let structure = Structure::from(vec![beam(MaterialId::Steel), other]);
        let cost = |site: &Site| structure_cost(&structure, site, 4.0).unwrap();
        let usual = cost(&site);
        let volume = 10.0 * 0.5 * 4.0;
        // The steel is bolted to the ground all over.
        site.supply.materials.insert(MaterialId::Steel, 0.5);
        assert!((usual - cost(&site) - 500.0 * volume).abs() < 1e-6);
        site.supply.joints.insert(JointKind::Bolted, 3.0);
        assert!((usual - cost(&site) - (500.0 - 2.0 * 125.0) * volume).abs() < 1e-6);
    }

    #[test]
    fn merged_material_is_paid_once_even_where_three_meet() {
        // Three lie on each other from 0 to 10 m, 2 to 12 m and 4 to 14 m.
        let members: Vec<Member> = [0.0, 2.0, 4.0]
            .map(|shift| {
                let mut member = beam(MaterialId::Steel);
                for station in &mut member.stations {
                    station.position.x += shift;
                }
                member
            })
            .to_vec();
        let mut structure = Structure::from(members);
        let cost = |structure: &Structure| {
            let joints = joints(structure, &Site::default()).unwrap();
            let prices: f64 = joints.iter().map(|j| j.cost(4.0, &Supply::default())).sum();
            let price = MaterialId::Steel.properties().cost_per_volume * 0.5 * 4.0;
            (structure_cost(structure, &Site::default(), 4.0).unwrap() - prices) / price
        };
        assert!((cost(&structure) - 14.0).abs() < 1e-6);
        // The first two only share 8 m, of which the third has 6 m. There all are one solid through
        // it, and beside it the two stay whole. It does not matter which of them comes first.
        let shifts = structure.members.clone();
        for order in [
            [0, 1, 2],
            [0, 2, 1],
            [1, 0, 2],
            [1, 2, 0],
            [2, 0, 1],
            [2, 1, 0],
        ] {
            structure.members = order.map(|i: usize| shifts[i].clone()).to_vec();
            let place = |member: usize| order.iter().position(|&i| i == member).unwrap();
            structure.joints = vec![JointSetting {
                between: [PartId::Member(place(0)), PartId::Member(place(1))],
                near: Point { x: 6.0, y: 0.0 },
                joint: JointType::Bolted,
            }];
            assert!((cost(&structure) - 16.0).abs() < 1e-6, "{order:?}");
        }
    }

    #[test]
    fn rejects_invalid_width() {
        for width in [0.0, -4.0, f64::NAN, f64::INFINITY] {
            assert_eq!(
                structure_cost(&Structure::default(), &Site::default(), width),
                Err(ModelError::InvalidWidth)
            );
        }
    }

    #[test]
    fn empty_structure_is_free() {
        let bill = cost_breakdown(&Structure::default(), &Site::default(), 4.0).unwrap();
        assert!(bill.total == 0.0 && bill.total.is_sign_positive());
        assert_eq!(bill.lines, []);
    }
}
