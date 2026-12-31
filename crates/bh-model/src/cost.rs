use std::collections::BTreeMap;

use serde::Serialize;

use crate::joint::{areas_given_up, bodies};
use crate::{MaterialId, ModelError, Site, Structure, joints};

/// What a line of the breakdown is for.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum CostItem {
    /// All of one material, in cubic metres.
    Material { material: MaterialId },
    /// All joints with the same rate, in square metres seen from the side.
    Joints,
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
/// keep is paid once.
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
            let rate = material.properties().cost_per_volume;
            CostLine::new(CostItem::Material { material }, volume, rate)
        })
        .collect();
    // Mostly one entry, as long as every type has the same rate.
    let mut areas: Vec<(f64, f64)> = Vec::new();
    for joint in &joints {
        let (rate, area) = (joint.cost_per_area(width), joint.region.area());
        match areas.iter_mut().find(|(other, _)| *other == rate) {
            Some((_, total)) => *total += area,
            None => areas.push((rate, area)),
        }
    }
    lines.extend(
        (areas.into_iter()).map(|(rate, area)| CostLine::new(CostItem::Joints, area, rate)),
    );
    lines.retain(|line| line.cost > 0.0);
    // Not `sum`, which gives -0 for an empty structure.
    let total = lines.iter().fold(0.0, |total, line| total + line.cost);
    Ok(CostBreakdown { total, lines })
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
            (CostItem::Joints, 0.5, 500.0),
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
            let prices: f64 = joints.iter().map(|j| j.cost(4.0)).sum();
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
