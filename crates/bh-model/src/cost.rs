use crate::{ModelError, Structure};

/// Total material cost: each member's volume times its material's cost per volume.
///
/// `width` is the out-of-plane size of the structure in metres.
/// PLACEHOLDER: overlapping members are each charged in full, and joints are not yet priced.
pub fn structure_cost(structure: &Structure, width: f64) -> Result<f64, ModelError> {
    if !(width.is_finite() && width > 0.0) {
        return Err(ModelError::InvalidWidth);
    }
    // Not `sum`, which gives -0 for an empty structure.
    structure.members.iter().try_fold(0.0, |total, m| {
        Ok(total + m.area()? * width * m.material.properties().cost_per_volume)
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{CurveType, MaterialId, Member, Point, Station};

    fn beam(material: MaterialId) -> Member {
        let station = |x| Station {
            position: Point { x, y: 0.0 },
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
        let structure = Structure {
            members: vec![beam(MaterialId::Steel), beam(MaterialId::Concrete)],
        };
        let volume = 10.0 * 0.5 * 4.0;
        let expected = volume
            * (MaterialId::Steel.properties().cost_per_volume
                + MaterialId::Concrete.properties().cost_per_volume);
        assert!((structure_cost(&structure, 4.0).unwrap() - expected).abs() < 1e-9);
    }

    #[test]
    fn rejects_invalid_width() {
        for width in [0.0, -4.0, f64::NAN, f64::INFINITY] {
            assert_eq!(
                structure_cost(&Structure::default(), width),
                Err(ModelError::InvalidWidth)
            );
        }
    }

    #[test]
    fn empty_structure_is_free() {
        let cost = structure_cost(&Structure::default(), 4.0).unwrap();
        assert!(cost == 0.0 && cost.is_sign_positive());
    }
}
