use crate::{ModelError, Site, Structure, joints};

/// What a structure costs: each member's volume times its material's cost per volume, and a price
/// for each joint, including those with the ground.
///
/// `width` is the out-of-plane size of the structure in metres.
/// PLACEHOLDER: overlapping members are each charged in full (#16).
pub fn structure_cost(structure: &Structure, site: &Site, width: f64) -> Result<f64, ModelError> {
    if !(width.is_finite() && width > 0.0) {
        return Err(ModelError::InvalidWidth);
    }
    // Not `sum`, which gives -0 for an empty structure.
    let materials = structure.members.iter().try_fold(0.0, |total, m| {
        Ok::<f64, ModelError>(total + m.area()? * width * m.material.properties().cost_per_volume)
    })?;
    let joints = joints(structure, site)?;
    Ok(joints
        .iter()
        .fold(materials, |total, joint| total + joint.joint.cost()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        Anchor, CurveType, JointSetting, JointType, MaterialId, Member, PartId, Point, Station,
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
    fn each_joint_adds_its_price_whatever_its_size() {
        let cost =
            |structure: &Structure, site: &Site| structure_cost(structure, site, 4.0).unwrap();
        let (open, ground) = (
            Site::default(),
            Site {
                anchors: vec![Anchor {
                    body: beam(MaterialId::Concrete),
                }],
            },
        );
        let one = Structure::from(vec![beam(MaterialId::Steel)]);
        let mut two = Structure::from(vec![beam(MaterialId::Steel), beam(MaterialId::Steel)]);
        let steel = cost(&one, &open);
        let fixed = JointType::Fixed.cost();
        assert!(fixed > 0.0);
        assert!((cost(&one, &ground) - steel - fixed).abs() < 1e-9);
        assert!((cost(&two, &ground) - 2.0 * steel - 3.0 * fixed).abs() < 1e-9);
        let pin = JointType::Pinned { at: None };
        two.joints = vec![JointSetting {
            between: [PartId::Member(0), PartId::Member(1)],
            near: Point { x: 5.0, y: 0.0 },
            joint: pin,
        }];
        assert!((cost(&two, &open) - 2.0 * steel - pin.cost()).abs() < 1e-9);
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
        let cost = structure_cost(&Structure::default(), &Site::default(), 4.0).unwrap();
        assert!(cost == 0.0 && cost.is_sign_positive());
    }
}
