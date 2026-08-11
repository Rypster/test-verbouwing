import { Point, Wall, Zone, Opening, WallType, BackgroundImage } from '../types';
import { snapToFloorplanBlackLines } from './imageSnap';

export function dist(p1: Point, p2: Point): number {
  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;
  return Math.hypot(dx, dy);
}

export function distToSegment(p: Point, v: Point, w: Point): { distance: number; projection: Point; ratio: number } {
  const l2 = (w.x - v.x) ** 2 + (w.y - v.y) ** 2;
  if (l2 === 0) return { distance: dist(p, v), projection: v, ratio: 0 };
  
  let t = ((p.x - v.x) * (w.x - v.x) + (p.y - v.y) * (w.y - v.y)) / l2;
  t = Math.max(0, Math.min(1, t));
  
  const projection = {
    x: v.x + t * (w.x - v.x),
    y: v.y + t * (w.y - v.y),
  };
  
  return {
    distance: dist(p, projection),
    projection,
    ratio: t,
  };
}

/**
 * thicknessCm is treated as world-pixels (UI labels it "px").
 * halfThick is therefore thickness/2 in the same coordinate space as wall endpoints.
 */
export function getOuterWallFaces(
  wall: Wall,
  wallThicknesses: Record<WallType, number>,
  _scalePxPerMeter: number
): { line1: { p1: Point; p2: Point }; line2: { p1: Point; p2: Point } } {
  const thicknessPx = wall.thicknessCm || wallThicknesses[wall.type] || 12;
  const halfThick = thicknessPx / 2;

  const dx = wall.x2 - wall.x1;
  const dy = wall.y2 - wall.y1;
  const len = Math.hypot(dx, dy);

  if (len < 1e-4) {
    const p = { x: wall.x1, y: wall.y1 };
    return { line1: { p1: p, p2: p }, line2: { p1: p, p2: p } };
  }

  const nx = -dy / len;
  const ny = dx / len;

  return {
    line1: {
      p1: { x: wall.x1 + nx * halfThick, y: wall.y1 + ny * halfThick },
      p2: { x: wall.x2 + nx * halfThick, y: wall.y2 + ny * halfThick },
    },
    line2: {
      p1: { x: wall.x1 - nx * halfThick, y: wall.y1 - ny * halfThick },
      p2: { x: wall.x2 - nx * halfThick, y: wall.y2 - ny * halfThick },
    },
  };
}

export function snapToOuterWallEdges(
  p: Point,
  walls: Wall[],
  wallThicknesses: Record<WallType, number>,
  scalePxPerMeter: number,
  snapRadiusPx = 25
): { snapped: boolean; point: Point } {
  let bestDist = snapRadiusPx;
  let bestPoint: Point | null = null;

  for (const w of walls) {
    const faces = getOuterWallFaces(w, wallThicknesses, scalePxPerMeter);

    const res1 = distToSegment(p, faces.line1.p1, faces.line1.p2);
    if (res1.distance < bestDist) {
      bestDist = res1.distance;
      bestPoint = res1.projection;
    }

    const res2 = distToSegment(p, faces.line2.p1, faces.line2.p2);
    if (res2.distance < bestDist) {
      bestDist = res2.distance;
      bestPoint = res2.projection;
    }
  }

  if (bestPoint) {
    return { snapped: true, point: bestPoint };
  }
  return { snapped: false, point: p };
}

/**
 * Applies Orthogonal constraint (0, 90, 180, 270 deg) and Magnetic Snapping
 */
export function applyOrthoAndSnap(
  current: Point,
  prev: Point | null,
  walls: Wall[],
  orthoSnap: boolean,
  magneticSnap: boolean,
  snapRadiusPx = 20,
  backgrounds: BackgroundImage[] = [],
  snapDarknessThreshold = 50,
  snapSearchRadius = 25,
  drawingWallType?: WallType,
  isOpeningPlacement?: boolean,
  wallThicknesses: Record<WallType, number> = { Buitengevel: 18, Binnenmuur: 10, Scheidingswand: 8 },
  scalePxPerMeter = 50
): { point: Point; snapped: boolean; snapType?: 'endpoint' | 'midpoint' | 'perpendicular' | 'edge' | 'ortho' | 'image_line'; label?: string } {
  let p = { ...current };
  let isHoriz = false;

  // 1. Orthogonal lock if prev point exists
  if (orthoSnap && prev) {
    const dx = Math.abs(p.x - prev.x);
    const dy = Math.abs(p.y - prev.y);
    if (dx > dy) {
      p.y = prev.y; // Horizontal line
      isHoriz = true;
    } else {
      p.x = prev.x; // Vertical line
      isHoriz = false;
    }
  }

  if (!magneticSnap) {
    return { point: p, snapped: false };
  }

  // 1.5. Doors and Windows: ONLY snap to wall edge (no corners or midpoints)
  if (isOpeningPlacement) {
    let bestDist = snapRadiusPx + 15;
    let edgePoint: Point | null = null;
    for (const w of walls) {
      const v = { x: w.x1, y: w.y1 };
      const m = { x: w.x2, y: w.y2 };
      const res = distToSegment(p, v, m);
      if (res.distance < bestDist) {
        bestDist = res.distance;
        edgePoint = res.projection;
      }
    }
    if (edgePoint) {
      return { point: edgePoint, snapped: true, snapType: 'edge', label: 'MUUR' };
    }
    return { point: p, snapped: false };
  }

  // When Ortho is active with prev, strictly maintain the orthogonal coordinate (p.y = prev.y or p.x = prev.x)
  if (orthoSnap && prev) {
    const rayTol = snapRadiusPx + 18;
    let bestFaceDist = rayTol;
    let bestFacePoint: Point | null = null;
    let bestFaceLabel: string | undefined = undefined;
    let bestCornerDist = rayTol;
    let bestCornerPoint: Point | null = null;

    let rayStart: Point;
    let rayEnd: Point;
    if (isHoriz) {
      rayStart = { x: prev.x - 3000, y: prev.y };
      rayEnd = { x: prev.x + 3000, y: prev.y };
    } else {
      rayStart = { x: prev.x, y: prev.y - 3000 };
      rayEnd = { x: prev.x, y: prev.y + 3000 };
    }

    for (const w of walls) {
      const thicknessPx = w.thicknessCm || wallThicknesses[w.type] || 12;
      const halfThick = thicknessPx / 2;

      const w1 = { x: w.x1, y: w.y1 };
      const w2 = { x: w.x2, y: w.y2 };
      const lenW = dist(w1, w2);
      if (lenW < 1e-4) continue;

      const nx = -(w2.y - w1.y) / lenW;
      const ny = (w2.x - w1.x) / lenW;

      // Extend face lines past wall ends so corner intersections with the ortho ray still hit
      const EXT = 3000;
      const ux = (w2.x - w1.x) / lenW;
      const uy = (w2.y - w1.y) / lenW;
      const extend = (a: Point, b: Point) => ({
        p1: { x: a.x - ux * EXT, y: a.y - uy * EXT },
        p2: { x: b.x + ux * EXT, y: b.y + uy * EXT },
      });

      // Priority 1: outer faces, then centerline — infinite/extended lines, not clipped segments
      const faceCandidates = [
        {
          ...extend(
            { x: w1.x + nx * halfThick, y: w1.y + ny * halfThick },
            { x: w2.x + nx * halfThick, y: w2.y + ny * halfThick }
          ),
          label: 'HAAKS BUITENKANT',
          priority: 0,
        },
        {
          ...extend(
            { x: w1.x - nx * halfThick, y: w1.y - ny * halfThick },
            { x: w2.x - nx * halfThick, y: w2.y - ny * halfThick }
          ),
          label: 'HAAKS BUITENKANT',
          priority: 0,
        },
        { ...extend(w1, w2), label: 'HAAKS OP MUUR', priority: 1 },
      ];

      for (const cand of faceCandidates) {
        const inter = lineSegmentIntersection(cand.p1, cand.p2, rayStart, rayEnd);
        if (!inter) continue;
        // Only accept hits near the actual wall span (plus thickness slack at ends)
        const along = (inter.x - w1.x) * ux + (inter.y - w1.y) * uy;
        if (along < -halfThick - 8 || along > lenW + halfThick + 8) continue;

        const d = dist(p, inter);
        if (d < bestFaceDist) {
          bestFaceDist = d;
          bestFacePoint = inter;
          bestFaceLabel = cand.label;
        }
      }

      // Priority 2 (fallback only): centerline endpoints projected onto ortho ray
      for (const ep of [w1, w2]) {
        if (isHoriz) {
          if (Math.abs(ep.y - prev.y) < 14) {
            const projEp = { x: ep.x, y: prev.y };
            const d = dist(p, projEp);
            if (d < bestCornerDist) {
              bestCornerDist = d;
              bestCornerPoint = projEp;
            }
          }
        } else {
          if (Math.abs(ep.x - prev.x) < 14) {
            const projEp = { x: prev.x, y: ep.y };
            const d = dist(p, projEp);
            if (d < bestCornerDist) {
              bestCornerDist = d;
              bestCornerPoint = projEp;
            }
          }
        }
      }
    }

    // Prefer face hit; corner only if no face within tolerance
    if (bestFacePoint) {
      return {
        point: bestFacePoint,
        snapped: true,
        snapType: 'ortho',
        label: bestFaceLabel || 'HAAKS',
      };
    }
    if (bestCornerPoint) {
      return {
        point: bestCornerPoint,
        snapped: true,
        snapType: 'ortho',
        label: 'HAAKS HOEK',
      };
    }

    if (backgrounds.length > 0) {
      const imgSnap = snapToFloorplanBlackLines(current, prev, backgrounds, snapDarknessThreshold, snapSearchRadius);
      if (imgSnap && imgSnap.snapped) {
        const orthoImgPoint = isHoriz ? { x: imgSnap.point.x, y: prev.y } : { x: prev.x, y: imgSnap.point.y };
        return {
          point: orthoImgPoint,
          snapped: true,
          snapType: 'image_line',
          label: imgSnap.label,
        };
      }
    }

    return { point: p, snapped: false };
  }

  // 2. Endpoint Snapping
  let bestDist = snapRadiusPx;
  let snappedPoint: Point | null = null;
  let snapType: 'endpoint' | 'midpoint' | 'perpendicular' | 'edge' | 'ortho' | 'image_line' | undefined = undefined;
  let label: string | undefined = undefined;

  for (const w of walls) {
    const p1 = { x: w.x1, y: w.y1 };
    const p2 = { x: w.x2, y: w.y2 };

    const d1 = dist(p, p1);
    if (d1 < bestDist) {
      bestDist = d1;
      snappedPoint = p1;
      snapType = 'endpoint';
      label = 'HOEK';
    }

    const d2 = dist(p, p2);
    if (d2 < bestDist) {
      bestDist = d2;
      snappedPoint = p2;
      snapType = 'endpoint';
      label = 'HOEK';
    }
  }

  if (snappedPoint) {
    return { point: snappedPoint, snapped: true, snapType, label };
  }

  // 2.5 Outer edge snapping — all wall types + calibrate
  // (fixes placing interior walls against thick exterior walls)
  if (
    drawingWallType === 'Binnenmuur' ||
    drawingWallType === 'Scheidingswand' ||
    drawingWallType === 'Buitengevel' ||
    drawingWallType === ('calibrate' as any)
  ) {
    const outerSnap = snapToOuterWallEdges(p, walls, wallThicknesses, scalePxPerMeter, snapRadiusPx + 12);
    if (outerSnap.snapped) {
      return { point: outerSnap.point, snapped: true, snapType: 'edge', label: 'BUITENKANT MUUR' };
    }
  }

  // 3. Midpoint Snapping
  for (const w of walls) {
    const mid = { x: (w.x1 + w.x2) / 2, y: (w.y1 + w.y2) / 2 };
    const dMid = dist(p, mid);
    if (dMid < snapRadiusPx + 4) {
      return { point: mid, snapped: true, snapType: 'midpoint', label: 'MIDDEN' };
    }
  }

  // 4. Perpendicular Foot Snapping
  if (prev) {
    for (const w of walls) {
      const v = { x: w.x1, y: w.y1 };
      const m = { x: w.x2, y: w.y2 };
      const projRes = distToSegment(prev, v, m);
      if (projRes.ratio >= 0.02 && projRes.ratio <= 0.98) {
        const perpPoint = projRes.projection;
        const dPerp = dist(p, perpPoint);
        if (dPerp < snapRadiusPx + 6) {
          return { point: perpPoint, snapped: true, snapType: 'perpendicular', label: 'HAAKS' };
        }
      }
    }
  }

  // 5. Wall Edge Snapping
  for (const w of walls) {
    const v = { x: w.x1, y: w.y1 };
    const m = { x: w.x2, y: w.y2 };
    const res = distToSegment(p, v, m);
    if (res.distance < snapRadiusPx) {
      return { point: res.projection, snapped: true, snapType: 'edge', label: 'MUUR' };
    }
  }

  // 6. Image-based floorplan black line snapping
  if (backgrounds.length > 0) {
    const imgSnap = snapToFloorplanBlackLines(current, prev, backgrounds, snapDarknessThreshold, snapSearchRadius);
    if (imgSnap && imgSnap.snapped) {
      return {
        point: imgSnap.point,
        snapped: true,
        snapType: 'image_line',
        label: imgSnap.label,
      };
    }
  }

  return { point: p, snapped: false };
}

/**
 * Calculates net wall area in m2
 */
export function getWallMetrics(
  wall: Wall,
  openings: Opening[],
  scalePxPerMeter: number,
  allWalls?: Wall[],
  wallThicknesses?: Record<WallType, number>
) {
  // Prefer clear span (inner face to inner face) when wall set is available —
  // this is the length used for labels and surface area.
  let lengthMeters: number;
  if (allWalls && wallThicknesses) {
    lengthMeters = getWallClearSpan(wall, allWalls, wallThicknesses, scalePxPerMeter).lengthMeters;
  } else {
    const wallPixelLen = dist({ x: wall.x1, y: wall.y1 }, { x: wall.x2, y: wall.y2 });
    lengthMeters = wallPixelLen / scalePxPerMeter;
  }

  const grossAreaM2 = lengthMeters * wall.heightMeters;

  const wallOpenings = openings.filter((o) => wall.openings.includes(o.id));
  const openingsAreaM2 = wallOpenings.reduce(
    (sum, o) => sum + o.widthMeters * o.heightMeters,
    0
  );

  const netAreaM2 = Math.max(0, grossAreaM2 - openingsAreaM2);

  return {
    lengthMeters,
    grossAreaM2,
    openingsAreaM2,
    netAreaM2,
  };
}

/**
 * Clear span (vrije span) of a wall segment: distance between the bounding
 * faces of connecting walls at each end (inner-corner to inner-corner).
 * Returns the two points used for the measure so selection can draw a debug line.
 *
 * At each endpoint we find connecting walls (T or L). For each, we take the
 * outer-face plane that lies closer to the segment midpoint — that is the
 * plane that bounds this span. Fallback at an end with no connection: the
 * geometric endpoint itself.
 */
export function getWallClearSpan(
  wall: Wall,
  allWalls: Wall[],
  wallThicknesses: Record<WallType, number>,
  scalePxPerMeter: number
): { lengthMeters: number; p0: Point; p1: Point; usedCorners: boolean } {
  const e0 = { x: wall.x1, y: wall.y1 };
  const e1 = { x: wall.x2, y: wall.y2 };
  const L = dist(e0, e1);
  if (L < 1e-4) {
    return { lengthMeters: 0, p0: e0, p1: e1, usedCorners: false };
  }

  const ux = (e1.x - e0.x) / L;
  const uy = (e1.y - e0.y) / L;
  const mid = { x: (e0.x + e1.x) / 2, y: (e0.y + e1.y) / 2 };

  const projectT = (p: Point) => (p.x - e0.x) * ux + (p.y - e0.y) * uy;

  const findConnectors = (end: Point): Wall[] => {
    const found: Wall[] = [];
    for (const c of allWalls) {
      if (c.id === wall.id) continue;
      const halfC = (c.thicknessCm || wallThicknesses[c.type] || 12) / 2;
      const tol = Math.max(14, halfC + 10);
      const d1 = dist(end, { x: c.x1, y: c.y1 });
      const d2 = dist(end, { x: c.x2, y: c.y2 });
      const seg = distToSegment(end, { x: c.x1, y: c.y1 }, { x: c.x2, y: c.y2 });
      if (d1 < tol || d2 < tol || seg.distance < tol) {
        found.push(c);
      }
    }
    return found;
  };

  /**
   * Bound at an end. Prefer true T-connectors (different wall type, endpoint of
   * connector lands on this end) over same-type L-corner continuations of a
   * façade — those can inset further (thicker) but are not the free-span edge.
   */
  const boundT = (end: Point, side: 'start' | 'end'): { t: number; found: boolean } => {
    const connectors = findConnectors(end);
    if (connectors.length === 0) {
      return { t: side === 'start' ? 0 : L, found: false };
    }

    const endTol = Math.max(14, (wall.thicknessCm || 12) / 2 + 8);

    type Ranked = { c: Wall; isT: boolean };
    const ranked: Ranked[] = [];

    for (const c of connectors) {
      const lenC = dist({ x: c.x1, y: c.y1 }, { x: c.x2, y: c.y2 }) || 1;
      const cux = (c.x2 - c.x1) / lenC;
      const cuy = (c.y2 - c.y1) / lenC;
      if (Math.abs(ux * cux + uy * cuy) > 0.85) continue; // parallel

      const d1 = dist(end, { x: c.x1, y: c.y1 });
      const d2 = dist(end, { x: c.x2, y: c.y2 });
      // T: connector actually terminates at this end (not just passes by as a long face)
      const endsHere = d1 < endTol || d2 < endTol;
      const differentType = c.type !== wall.type;
      const isT = endsHere && differentType;

      ranked.push({ c, isT });
    }

    if (ranked.length === 0) {
      return { t: side === 'start' ? 0 : L, found: false };
    }

    const hasT = ranked.some((r) => r.isT);
    const pool = hasT ? ranked.filter((r) => r.isT) : ranked;

    let bestT: number | null = null;

    for (const { c } of pool) {
      const faces = getOuterWallFaces(c, wallThicknesses, scalePxPerMeter);
      for (const face of [faces.line1, faces.line2]) {
        const samples: Point[] = [face.p1, face.p2];
        const ontoFace = distToSegment(end, face.p1, face.p2);
        samples.push(ontoFace.projection);

        for (const s of samples) {
          const t = projectT(s);
          if (side === 'start') {
            if (t >= -2 && t <= L * 0.65) {
              if (bestT === null || t > bestT) bestT = t;
            }
          } else {
            if (t <= L + 2 && t >= L * 0.35) {
              if (bestT === null || t < bestT) bestT = t;
            }
          }
        }
      }
    }

    if (bestT === null) {
      return { t: side === 'start' ? 0 : L, found: false };
    }
    return { t: Math.max(0, Math.min(L, bestT)), found: true };
  };

  const b0 = boundT(e0, 'start');
  const b1 = boundT(e1, 'end');

  let t0 = b0.t;
  let t1 = b1.t;
  if (t1 < t0) {
    // Degenerate / overlapping bounds — fall back to full segment
    t0 = 0;
    t1 = L;
  }

  const p0 = { x: e0.x + ux * t0, y: e0.y + uy * t0 };
  const p1 = { x: e0.x + ux * t1, y: e0.y + uy * t1 };
  const clearPx = t1 - t0;

  return {
    lengthMeters: clearPx / scalePxPerMeter,
    p0,
    p1,
    usedCorners: b0.found || b1.found,
  };
}

/**
 * Polygon Area using Shoelace formula
 */
export function calculatePolygonArea(points: Point[], scalePxPerMeter: number): number {
  if (points.length < 3) return 0;
  let area = 0;
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    area += points[i].x * points[j].y;
    area -= points[j].x * points[i].y;
  }
  area = Math.abs(area) / 2;
  // Convert from pixel^2 to m^2
  const areaM2 = area / (scalePxPerMeter * scalePxPerMeter);
  return Math.round(areaM2 * 100) / 100;
}

/**
 * Polygon Centroid
 */
export function getPolygonCentroid(points: Point[]): Point {
  if (points.length === 0) return { x: 0, y: 0 };
  if (points.length === 1) return points[0];
  if (points.length === 2) {
    return { x: (points[0].x + points[1].x) / 2, y: (points[0].y + points[1].y) / 2 };
  }

  let cx = 0;
  let cy = 0;
  let signedArea = 0;

  for (let i = 0; i < points.length; i++) {
    const x0 = points[i].x;
    const y0 = points[i].y;
    const i1 = (i + 1) % points.length;
    const x1 = points[i1].x;
    const y1 = points[i1].y;
    const a = x0 * y1 - x1 * y0;
    signedArea += a;
    cx += (x0 + x1) * a;
    cy += (y0 + y1) * a;
  }

  signedArea *= 0.5;
  if (Math.abs(signedArea) < 1e-5) {
    let sumX = 0;
    let sumY = 0;
    for (const p of points) {
      sumX += p.x;
      sumY += p.y;
    }
    return { x: sumX / points.length, y: sumY / points.length };
  }

  cx /= 6 * signedArea;
  cy /= 6 * signedArea;
  return { x: cx, y: cy };
}

/**
 * Ray casting algorithm for point in polygon
 */
export function pointInPoly(p: Point, polygon: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].x, yi = polygon[i].y;
    const xj = polygon[j].x, yj = polygon[j].y;

    const intersect =
      yi > p.y !== yj > p.y &&
      p.x < ((xj - xi) * (p.y - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/**
 * Intersection of 2 line segments
 */
export function lineSegmentIntersection(
  p1: Point,
  p2: Point,
  p3: Point,
  p4: Point
): Point | null {
  const denom = (p4.y - p3.y) * (p2.x - p1.x) - (p4.x - p3.x) * (p2.y - p1.y);
  if (denom === 0) return null; // Parallel

  const ua = ((p4.x - p3.x) * (p1.y - p3.y) - (p4.y - p3.y) * (p1.x - p3.x)) / denom;
  const ub = ((p2.x - p1.x) * (p1.y - p3.y) - (p2.y - p1.y) * (p1.x - p3.x)) / denom;

  if (ua >= 0 && ua <= 1 && ub >= 0 && ub <= 1) {
    return {
      x: p1.x + ua * (p2.x - p1.x),
      y: p1.y + ua * (p2.y - p1.y),
    };
  }
  return null;
}

/**
 * Splits a room/zone polygon using a cut line
 */
export function splitPolygonWithLine(polygon: Point[], cutStart: Point, cutEnd: Point): [Point[], Point[]] | null {
  if (polygon.length < 3) return null;

  const dx = cutEnd.x - cutStart.x;
  const dy = cutEnd.y - cutStart.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-4) return null;

  const ux = dx / len;
  const uy = dy / len;

  // Extend far so a short drag still crosses the whole zone
  const extStart = { x: cutStart.x - ux * 5000, y: cutStart.y - uy * 5000 };
  const extEnd = { x: cutEnd.x + ux * 5000, y: cutEnd.y + uy * 5000 };

  type Hit = { point: Point; edgeIndex: number; tAlong: number };
  const hits: Hit[] = [];

  for (let i = 0; i < polygon.length; i++) {
    const p1 = polygon[i];
    const p2 = polygon[(i + 1) % polygon.length];
    const pt = lineSegmentIntersection(p1, p2, extStart, extEnd);
    if (!pt) continue;
    // Skip near-duplicate hits (corner shared by two edges)
    if (hits.some((h) => dist(h.point, pt) < 1.5)) continue;
    const tAlong = (pt.x - cutStart.x) * ux + (pt.y - cutStart.y) * uy;
    hits.push({ point: pt, edgeIndex: i, tAlong });
  }

  if (hits.length < 2) return null;

  // For a clean bipartition take the two hits closest to the drawn segment,
  // ordered along the polygon boundary.
  hits.sort((a, b) => a.tAlong - b.tAlong);
  // Prefer a pair that brackets the drawn segment midpoint when possible
  let intA = hits[0];
  let intB = hits[hits.length - 1];
  if (hits.length > 2) {
    // Pick two intersections with largest separation along cut that still
    // split the polygon into two non-empty chains
    intA = hits[0];
    intB = hits[hits.length - 1];
  }

  // Order by walking the polygon (edge index)
  if (intA.edgeIndex > intB.edgeIndex) {
    const tmp = intA;
    intA = intB;
    intB = tmp;
  }

  const poly1: Point[] = [intA.point];
  {
    let i = intA.edgeIndex;
    while (i !== intB.edgeIndex) {
      i = (i + 1) % polygon.length;
      poly1.push(polygon[i]);
    }
    poly1.push(intB.point);
    // Shared cut edge back to intA (adjacent zones, no gap)
  }

  const poly2: Point[] = [intB.point];
  {
    let i = intB.edgeIndex;
    while (i !== intA.edgeIndex) {
      i = (i + 1) % polygon.length;
      poly2.push(polygon[i]);
    }
    poly2.push(intA.point);
  }

  // Need at least a triangle on each side (2 boundary verts + 2 cut ends, dedupe)
  const dedupe = (poly: Point[]) => {
    const out: Point[] = [];
    for (const p of poly) {
      if (out.length === 0 || dist(out[out.length - 1], p) > 0.5) out.push(p);
    }
    if (out.length >= 2 && dist(out[0], out[out.length - 1]) < 0.5) out.pop();
    return out;
  };

  const a = dedupe(poly1);
  const b = dedupe(poly2);
  if (a.length >= 3 && b.length >= 3) return [a, b];
  return null;
}

/**
 * Snaps a point to outer faces of walls taking wall thickness into account
 */
export function snapToWallOuterEdges(
  p: Point,
  walls: Wall[],
  scalePxPerMeter: number,
  wallThicknesses: Record<WallType, number>,
  maxDistancePx = 25
): { point: Point; snapped: boolean; label?: string } {
  let bestDist = maxDistancePx;
  let bestPoint: Point | null = null;

  for (const w of walls) {
    // thicknessCm is world-pixels (same unit as wall endpoints)
    const thicknessPx = w.thicknessCm || wallThicknesses[w.type] || 20;
    const halfThick = thicknessPx / 2;

    const dx = w.x2 - w.x1;
    const dy = w.y2 - w.y1;
    const len = Math.hypot(dx, dy);
    if (len < 1e-4) continue;

    // Normal vector perpendicular to wall
    const nx = -dy / len;
    const ny = dx / len;

    // Outer face 1 (left)
    const f1Start = { x: w.x1 + nx * halfThick, y: w.y1 + ny * halfThick };
    const f1End = { x: w.x2 + nx * halfThick, y: w.y2 + ny * halfThick };

    // Outer face 2 (right)
    const f2Start = { x: w.x1 - nx * halfThick, y: w.y1 - ny * halfThick };
    const f2End = { x: w.x2 - nx * halfThick, y: w.y2 - ny * halfThick };

    // Check distance to both outer face segments
    const res1 = distToSegment(p, f1Start, f1End);
    if (res1.distance < bestDist) {
      bestDist = res1.distance;
      bestPoint = res1.projection;
    }

    const res2 = distToSegment(p, f2Start, f2End);
    if (res2.distance < bestDist) {
      bestDist = res2.distance;
      bestPoint = res2.projection;
    }

    // Check distance to wall end outer corners
    const outerCorners = [f1Start, f1End, f2Start, f2End];
    for (const corner of outerCorners) {
      const d = dist(p, corner);
      if (d < bestDist) {
        bestDist = d;
        bestPoint = corner;
      }
    }
  }

  if (bestPoint) {
    return { point: bestPoint, snapped: true, label: 'BUITENRAND' };
  }
  return { point: p, snapped: false };
}

/**
 * Detects all enclosed rooms/polygons formed by wall segments
 */
export function detectEnclosedRooms(walls: Wall[]): Point[][] {
  // Half-edge face enumeration (same spirit as Geometry.js findRoomAtPoint).
  // Requires walls to be split at T-junctions in the data model.
  if (walls.length < 3) return [];

  const eps = 14;

  const rawPts: Point[] = [];
  for (const w of walls) {
    if (dist({ x: w.x1, y: w.y1 }, { x: w.x2, y: w.y2 }) < 1) continue;
    rawPts.push({ x: w.x1, y: w.y1 }, { x: w.x2, y: w.y2 });
  }
  if (rawPts.length < 3) return [];

  // Union-find vertex clustering
  const parent = rawPts.map((_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  const unite = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[ra] = rb;
  };

  for (let i = 0; i < rawPts.length; i++) {
    for (let j = i + 1; j < rawPts.length; j++) {
      if (dist(rawPts[i], rawPts[j]) < eps) unite(i, j);
    }
  }

  const clusterSum = new Map<number, { x: number; y: number; count: number }>();
  rawPts.forEach((p, i) => {
    const r = find(i);
    if (!clusterSum.has(r)) clusterSum.set(r, { x: 0, y: 0, count: 0 });
    const s = clusterSum.get(r)!;
    s.x += p.x;
    s.y += p.y;
    s.count += 1;
  });

  const rootToIdx = new Map<number, number>();
  const vertices: Point[] = [];
  clusterSum.forEach((s, root) => {
    rootToIdx.set(root, vertices.length);
    vertices.push({ x: s.x / s.count, y: s.y / s.count });
  });

  const getVertexIdx = (p: Point): number => {
    let best = -1;
    let bestD = eps;
    for (let i = 0; i < rawPts.length; i++) {
      const d = dist(rawPts[i], p);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    if (best === -1) return -1;
    return rootToIdx.get(find(best)) ?? -1;
  };

  type HE = { u: number; v: number; angle: number; twinIdx: number; next: number | null };
  const edges: HE[] = [];

  for (const w of walls) {
    if (dist({ x: w.x1, y: w.y1 }, { x: w.x2, y: w.y2 }) < 1) continue;
    const u = getVertexIdx({ x: w.x1, y: w.y1 });
    const v = getVertexIdx({ x: w.x2, y: w.y2 });
    if (u < 0 || v < 0 || u === v) continue;

    const angleUV = Math.atan2(vertices[v].y - vertices[u].y, vertices[v].x - vertices[u].x);
    const angleVU = Math.atan2(vertices[u].y - vertices[v].y, vertices[u].x - vertices[v].x);
    edges.push({ u, v, angle: angleUV, twinIdx: -1, next: null });
    edges.push({ u: v, v: u, angle: angleVU, twinIdx: -1, next: null });
  }

  if (edges.length === 0) return [];

  for (let i = 0; i < edges.length; i++) {
    for (let j = i + 1; j < edges.length; j++) {
      if (edges[i].u === edges[j].v && edges[i].v === edges[j].u) {
        edges[i].twinIdx = j;
        edges[j].twinIdx = i;
      }
    }
  }

  const outgoing: number[][] = Array.from({ length: vertices.length }, () => []);
  edges.forEach((e, idx) => outgoing[e.u].push(idx));
  outgoing.forEach((list) => list.sort((a, b) => edges[a].angle - edges[b].angle));

  for (let u = 0; u < vertices.length; u++) {
    const outList = outgoing[u];
    for (let i = 0; i < outList.length; i++) {
      const eIdx = outList[i];
      const twinIdx = edges[eIdx].twinIdx;
      if (twinIdx === -1) continue;
      const v = edges[eIdx].v;
      const vOutList = outgoing[v];
      const twinPos = vOutList.indexOf(twinIdx);
      if (twinPos !== -1) {
        const nextEdgeIdx = vOutList[(twinPos - 1 + vOutList.length) % vOutList.length];
        edges[eIdx].next = nextEdgeIdx;
      }
    }
  }

  const faces: Point[][] = [];
  const seen = new Set<string>();
  const visited = new Set<number>();

  edges.forEach((e, startIdx) => {
    if (visited.has(startIdx) || e.next === null) return;

    const cycle: number[] = [];
    let curr: number | null = startIdx;
    let valid = true;

    while (curr !== null && !visited.has(curr)) {
      visited.add(curr);
      cycle.push(curr);
      curr = edges[curr].next;
      if (curr === null || cycle.length > edges.length) {
        valid = false;
        break;
      }
    }

    if (valid && curr === startIdx && cycle.length >= 3) {
      const poly = cycle.map((ei) => vertices[edges[ei].u]);
      let area = 0;
      for (let i = 0; i < poly.length; i++) {
        const j = (i + 1) % poly.length;
        area += poly[i].x * poly[j].y - poly[j].x * poly[i].y;
      }
      area = Math.abs(area) / 2;
      if (area > 80) {
        const key = poly
          .map((p) => `${Math.round(p.x)},${Math.round(p.y)}`)
          .sort()
          .join('|');
        if (!seen.has(key)) {
          seen.add(key);
          faces.push(poly);
        }
      }
    }
  });

  faces.sort((a, b) => {
    const areaOf = (poly: Point[]) => {
      let s = 0;
      for (let i = 0; i < poly.length; i++) {
        const j = (i + 1) % poly.length;
        s += poly[i].x * poly[j].y - poly[j].x * poly[i].y;
      }
      return Math.abs(s) / 2;
    };
    return areaOf(a) - areaOf(b);
  });

  return faces;
}

/**
 * Finds the enclosed room polygon containing point p (smallest face).
 */
export function findEnclosedRoomAtPoint(p: Point, walls: Wall[]): Point[] | null {
  const rooms = detectEnclosedRooms(walls);
  let smallestRoom: Point[] | null = null;
  let smallestArea = Infinity;

  for (const room of rooms) {
    if (pointInPoly(p, room)) {
      let area = 0;
      for (let i = 0; i < room.length; i++) {
        const j = (i + 1) % room.length;
        area += room[i].x * room[j].y - room[j].x * room[i].y;
      }
      area = Math.abs(area) / 2;
      if (area < smallestArea) {
        smallestArea = area;
        smallestRoom = room;
      }
    }
  }

  return smallestRoom;
}

/**
 * Infinite line intersection helper
 */
function lineIntersectionInfinite(p1: Point, p2: Point, p3: Point, p4: Point): Point | null {
  const denom = (p4.y - p3.y) * (p2.x - p1.x) - (p4.x - p3.x) * (p2.y - p1.y);
  if (Math.abs(denom) < 1e-6) return null; // Parallel

  const ua = ((p4.x - p3.x) * (p1.y - p3.y) - (p4.y - p3.y) * (p1.x - p3.x)) / denom;
  return {
    x: p1.x + ua * (p2.x - p1.x),
    y: p1.y + ua * (p2.y - p1.y),
  };
}

/**
 * Shrinks a room polygon inwards to the inner faces/pixels of enclosing walls based on wall thicknesses
 */
/**
 * Robust inward offset of a centerline room polygon to the inner wall faces.
 * Uses half-plane clipping (Sutherland–Hodgman) per edge — no miter spikes at T-junctions.
 */
export function getInnerRoomPolygon(
  polygon: Point[],
  walls: Wall[],
  wallThicknesses: Record<WallType, number>,
  _scalePxPerMeter: number
): Point[] {
  if (polygon.length < 3) return polygon;

  // Area-weighted centroid (vertex average fails for L-shapes — falls outside)
  let cx = 0;
  let cy = 0;
  let area2 = 0;
  for (let i = 0; i < polygon.length; i++) {
    const j = (i + 1) % polygon.length;
    const cross = polygon[i].x * polygon[j].y - polygon[j].x * polygon[i].y;
    area2 += cross;
    cx += (polygon[i].x + polygon[j].x) * cross;
    cy += (polygon[i].y + polygon[j].y) * cross;
  }
  if (Math.abs(area2) > 1e-6) {
    cx /= 3 * area2;
    cy /= 3 * area2;
  } else {
    cx = 0;
    cy = 0;
    for (const p of polygon) {
      cx += p.x;
      cy += p.y;
    }
    cx /= polygon.length;
    cy /= polygon.length;
  }
  // If still outside (concave), pull toward bbox center until inside
  let centroid = { x: cx, y: cy };
  if (!pointInPoly(centroid, polygon)) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of polygon) {
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
    }
    const bx = (minX + maxX) / 2;
    const by = (minY + maxY) / 2;
    for (let t = 0; t <= 1.001; t += 0.1) {
      const tx = cx + (bx - cx) * t;
      const ty = cy + (by - cy) * t;
      if (pointInPoly({ x: tx, y: ty }, polygon)) {
        centroid = { x: tx, y: ty };
        break;
      }
    }
  }

  /** Clip subject polygon to half-plane: n·(p - planePt) >= 0 */
  const clipToHalfPlane = (subj: Point[], planePt: Point, nx: number, ny: number): Point[] => {
    if (subj.length < 3) return subj;
    const out: Point[] = [];
    const inside = (p: Point) => (p.x - planePt.x) * nx + (p.y - planePt.y) * ny >= -0.01;
    const intersect = (a: Point, b: Point): Point => {
      const da = (a.x - planePt.x) * nx + (a.y - planePt.y) * ny;
      const db = (b.x - planePt.x) * nx + (b.y - planePt.y) * ny;
      const t = da / (da - db || 1e-12);
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    };

    for (let i = 0; i < subj.length; i++) {
      const cur = subj[i];
      const prev = subj[(i + subj.length - 1) % subj.length];
      const curIn = inside(cur);
      const prevIn = inside(prev);
      if (curIn) {
        if (!prevIn) out.push(intersect(prev, cur));
        out.push(cur);
      } else if (prevIn) {
        out.push(intersect(prev, cur));
      }
    }
    return out;
  };

  let poly = polygon.map((p) => ({ ...p }));

  for (let i = 0; i < polygon.length; i++) {
    const pA = polygon[i];
    const pB = polygon[(i + 1) % polygon.length];
    const mid = { x: (pA.x + pB.x) / 2, y: (pA.y + pB.y) / 2 };
    const dx = pB.x - pA.x;
    const dy = pB.y - pA.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-4) continue;

    // Unit normals both sides of the edge
    let nx = -dy / len;
    let ny = dx / len;
    // Point normal toward room centroid
    if ((centroid.x - mid.x) * nx + (centroid.y - mid.y) * ny < 0) {
      nx = -nx;
      ny = -ny;
    }

    // Match wall thickness at this edge
    let halfThick = 5;
    let bestD = 28;
    for (const w of walls) {
      const res = distToSegment(mid, { x: w.x1, y: w.y1 }, { x: w.x2, y: w.y2 });
      if (res.distance < bestD) {
        bestD = res.distance;
        halfThick = (w.thicknessCm || wallThicknesses[w.type] || 10) / 2;
      }
    }

    // Inner face plane: room is where n·(p - mid) >= halfThick
    const planePt = { x: mid.x + nx * halfThick, y: mid.y + ny * halfThick };
    poly = clipToHalfPlane(poly, planePt, nx, ny);
    if (poly.length < 3) return polygon; // failed — fall back to centerline
  }

  // Drop near-duplicate vertices
  const cleaned: Point[] = [];
  for (const p of poly) {
    if (cleaned.length === 0 || dist(cleaned[cleaned.length - 1], p) > 0.8) {
      cleaned.push(p);
    }
  }
  if (cleaned.length >= 2 && dist(cleaned[0], cleaned[cleaned.length - 1]) < 0.8) {
    cleaned.pop();
  }
  return cleaned.length >= 3 ? cleaned : polygon;
}


/**
 * Merges collinear/overlapping wall segments and splits intersecting wall segments
 */
/**
 * Add a wall segment, merge collinear pieces (including end-to-end),
 * split at T-junctions/crossings, and reattach openings.
 * existingOpenings is optional for backward compatibility.
 */
export function mergeAndSplitWalls(
  newWall: { x1: number; y1: number; x2: number; y2: number; type: WallType; thicknessCm: number },
  existingWalls: Wall[],
  wallCounter: number,
  existingOpenings: Opening[] = []
): { walls: Wall[]; openings: Opening[]; newChainEndpoint: Point; newWallCounter: number } {
  let updatedCounter = wallCounter;
  let wallsList = [...existingWalls];
  const oldWallsSnapshot = [...existingWalls];

  const p1 = { x: newWall.x1, y: newWall.y1 };
  const p2 = { x: newWall.x2, y: newWall.y2 };

  const lenNew = dist(p1, p2);
  if (lenNew < 3) {
    return {
      walls: wallsList,
      openings: existingOpenings,
      newChainEndpoint: p2,
      newWallCounter: updatedCounter,
    };
  }

  // 1. Check collinearity and overlap / end-to-end touch with existing walls
  const dxN = (p2.x - p1.x) / lenNew;
  const dyN = (p2.y - p1.y) / lenNew;

  let mergedWithExisting = false;
  let chainEndpoint = p2;
  // Lateral tolerance in world px; gap tolerance for end-to-end join
  const lateralTol = Math.max(8, (newWall.thicknessCm || 12) * 0.6);
  const gapTol = 12;

  for (let i = 0; i < wallsList.length; i++) {
    const w = wallsList[i];
    // Only merge walls of the exact same type (never Binnenmuur into Buitengevel etc.)
    if (w.type !== newWall.type) continue;

    const w1 = { x: w.x1, y: w.y1 };
    const w2 = { x: w.x2, y: w.y2 };
    const lenW = dist(w1, w2);
    if (lenW < 1e-4) continue;

    const dxW = (w2.x - w1.x) / lenW;
    const dyW = (w2.y - w1.y) / lenW;

    // Parallel / collinear (allow slight opposite direction)
    const dot = Math.abs(dxN * dxW + dyN * dyW);
    if (dot > 0.98) {
      // Lateral distance of new endpoints to existing wall line
      const lat1 = Math.abs((p1.x - w1.x) * -dyW + (p1.y - w1.y) * dxW);
      const lat2 = Math.abs((p2.x - w1.x) * -dyW + (p2.y - w1.y) * dxW);

      if (lat1 < lateralTol && lat2 < lateralTol) {
        const projP1 = (p1.x - w1.x) * dxW + (p1.y - w1.y) * dyW;
        const projP2 = (p2.x - w1.x) * dxW + (p2.y - w1.y) * dyW;

        const minW = 0;
        const maxW = lenW;
        const minP = Math.min(projP1, projP2);
        const maxP = Math.max(projP1, projP2);

        // Overlap OR near end-to-end (gap allowed)
        if (minP <= maxW + gapTol && maxP >= minW - gapTol) {
          mergedWithExisting = true;

          const combinedMin = Math.min(minW, minP);
          const combinedMax = Math.max(maxW, maxP);

          const newW1 = { x: w1.x + dxW * combinedMin, y: w1.y + dyW * combinedMin };
          const newW2 = { x: w1.x + dxW * combinedMax, y: w1.y + dyW * combinedMax };

          if (projP2 > maxW) {
            chainEndpoint = newW2;
          } else if (projP2 < minW) {
            chainEndpoint = newW1;
          } else {
            chainEndpoint = { x: w1.x + dxW * projP2, y: w1.y + dyW * projP2 };
          }

          wallsList[i] = {
            ...w,
            x1: newW1.x,
            y1: newW1.y,
            x2: newW2.x,
            y2: newW2.y,
            // Keep existing type; never promote. Thickness: keep the larger of the two.
            thicknessCm: Math.max(w.thicknessCm, newWall.thicknessCm),
          };

          break;
        }
      }
    }
  }

  if (!mergedWithExisting) {
    updatedCounter++;
    const addedWall: Wall = {
      id: `wall_${updatedCounter}`,
      label: `Muur ${updatedCounter}`,
      x1: p1.x,
      y1: p1.y,
      x2: p2.x,
      y2: p2.y,
      type: newWall.type,
      thicknessCm: newWall.thicknessCm,
      heightMeters: 2.6,
      openings: [],
      jobs: [],
    };
    wallsList.push(addedWall);
  }

  // 2. T-junctions: attach endpoint onto another wall's centerline.
  //    Do NOT globally snap to the nearest corner of any wall — that steals
  //    intentional HAAKS BUITENKANT placements. Only use endpoints of the
  //    wall being joined when the projection falls near those ends.
  {
    const tTol = 16;
    const minSeg = 12;
    let changed = true;
    let guard = 0;
    while (changed && guard < 12) {
      changed = false;
      guard++;
      outer: for (let i = 0; i < wallsList.length; i++) {
        const wA = wallsList[i];
        for (const which of ['start', 'end'] as const) {
          const ep =
            which === 'start'
              ? { x: wA.x1, y: wA.y1 }
              : { x: wA.x2, y: wA.y2 };

          // Pick the best non-parallel host wall by distance to its segment
          let bestJ = -1;
          let bestRes: { distance: number; projection: Point; ratio: number } | null = null;
          let bestLenB = 0;

          for (let j = 0; j < wallsList.length; j++) {
            if (i === j) continue;
            const wB = wallsList[j];
            const b1 = { x: wB.x1, y: wB.y1 };
            const b2 = { x: wB.x2, y: wB.y2 };
            const lenB = dist(b1, b2);
            if (lenB < 4) continue;

            const lenA = dist({ x: wA.x1, y: wA.y1 }, { x: wA.x2, y: wA.y2 }) || 1;
            const dot = Math.abs(
              ((wA.x2 - wA.x1) / lenA) * ((wB.x2 - wB.x1) / lenB) +
                ((wA.y2 - wA.y1) / lenA) * ((wB.y2 - wB.y1) / lenB)
            );
            if (dot > 0.92) continue;

            const res = distToSegment(ep, b1, b2);
            if (res.distance > tTol) continue;
            if (!bestRes || res.distance < bestRes.distance) {
              bestRes = res;
              bestJ = j;
              bestLenB = lenB;
            }
          }

          if (bestJ < 0 || !bestRes) continue;

          const wB = wallsList[bestJ];
          const b1 = { x: wB.x1, y: wB.y1 };
          const b2 = { x: wB.x2, y: wB.y2 };
          const distToB1 = bestRes.ratio * bestLenB;
          const distToB2 = (1 - bestRes.ratio) * bestLenB;

          // Near an end of THIS host wall only → share that vertex (no split)
          if (distToB1 < minSeg || distToB2 < minSeg) {
            const target = distToB1 <= distToB2 ? b1 : b2;
            if (dist(ep, target) > 0.5) {
              const snappedA: Wall =
                which === 'start'
                  ? { ...wA, x1: target.x, y1: target.y }
                  : { ...wA, x2: target.x, y2: target.y };
              wallsList = wallsList.map((w) => (w.id === wA.id ? snappedA : w));
              changed = true;
              break outer;
            }
            continue;
          }

          // True mid-T: both halves long enough
          if (bestLenB < minSeg * 2 + 1) continue;

          const hit = bestRes.projection;
          if (dist(ep, hit) < 0.5) continue; // already on centerline

          updatedCounter++;
          const sub1: Wall = {
            ...wB,
            id: `wall_${updatedCounter}`,
            label: `Muur ${updatedCounter}`,
            x1: wB.x1,
            y1: wB.y1,
            x2: hit.x,
            y2: hit.y,
            openings: [],
          };
          updatedCounter++;
          const sub2: Wall = {
            ...wB,
            id: `wall_${updatedCounter}`,
            label: `Muur ${updatedCounter}`,
            x1: hit.x,
            y1: hit.y,
            x2: wB.x2,
            y2: wB.y2,
            openings: [],
          };
          const snappedA: Wall =
            which === 'start'
              ? { ...wA, x1: hit.x, y1: hit.y }
              : { ...wA, x2: hit.x, y2: hit.y };

          wallsList = wallsList
            .filter((w) => w.id !== wA.id && w.id !== wB.id)
            .concat([snappedA, sub1, sub2]);
          changed = true;
          break outer;
        }
      }
    }
  }

  // 3. True crossings: split both walls at intersection
  let splitOccurred = true;
  let iterations = 0;

  while (splitOccurred && iterations < 8) {
    splitOccurred = false;
    iterations++;

    const nextWalls: Wall[] = [];
    const removedIds = new Set<string>();

    for (let i = 0; i < wallsList.length; i++) {
      if (removedIds.has(wallsList[i].id)) continue;
      const wA = wallsList[i];
      let wasSplit = false;

      for (let j = 0; j < wallsList.length; j++) {
        if (i === j || removedIds.has(wallsList[j].id)) continue;
        const wB = wallsList[j];

        const pA1 = { x: wA.x1, y: wA.y1 };
        const pA2 = { x: wA.x2, y: wA.y2 };
        const pB1 = { x: wB.x1, y: wB.y1 };
        const pB2 = { x: wB.x2, y: wB.y2 };

        const inter = lineSegmentIntersection(pA1, pA2, pB1, pB2);
        if (inter) {
          const resA = distToSegment(inter, pA1, pA2);
          const resB = distToSegment(inter, pB1, pB2);

          // Require both resulting pieces to stay meaningful (no micro stubs at corners)
          const lenAseg = dist(pA1, pA2);
          const lenBseg = dist(pB1, pB2);
          const minSegX = 12;
          const splitA =
            resA.ratio * lenAseg > minSegX && (1 - resA.ratio) * lenAseg > minSegX;
          const splitB =
            resB.ratio * lenBseg > minSegX && (1 - resB.ratio) * lenBseg > minSegX;

          if (splitA) {
            removedIds.add(wA.id);
            wasSplit = true;
            splitOccurred = true;

            updatedCounter++;
            const subA1: Wall = {
              ...wA,
              id: `wall_${updatedCounter}`,
              label: `Muur ${updatedCounter}`,
              x1: wA.x1,
              y1: wA.y1,
              x2: inter.x,
              y2: inter.y,
              openings: [],
            };
            updatedCounter++;
            const subA2: Wall = {
              ...wA,
              id: `wall_${updatedCounter}`,
              label: `Muur ${updatedCounter}`,
              x1: inter.x,
              y1: inter.y,
              x2: wA.x2,
              y2: wA.y2,
              openings: [],
            };

            nextWalls.push(subA1, subA2);

            if (splitB && !removedIds.has(wB.id)) {
              removedIds.add(wB.id);
              updatedCounter++;
              const subB1: Wall = {
                ...wB,
                id: `wall_${updatedCounter}`,
                label: `Muur ${updatedCounter}`,
                x1: wB.x1,
                y1: wB.y1,
                x2: inter.x,
                y2: inter.y,
                openings: [],
              };
              updatedCounter++;
              const subB2: Wall = {
                ...wB,
                id: `wall_${updatedCounter}`,
                label: `Muur ${updatedCounter}`,
                x1: inter.x,
                y1: inter.y,
                x2: wB.x2,
                y2: wB.y2,
                openings: [],
              };
              nextWalls.push(subB1, subB2);
            }
            break;
          }
        }
      }

      if (!wasSplit) {
        nextWalls.push(wA);
      }
    }

    wallsList = nextWalls;
  }

  // 4. L-corner join: nearby endpoints of roughly perpendicular walls →
  //    snap both to the intersection of their centerlines (true geometric corner).
  {
    const cornerTol = 18;
    let joined = true;
    let guard = 0;
    while (joined && guard < 20) {
      joined = false;
      guard++;
      outer: for (let i = 0; i < wallsList.length; i++) {
        const a = wallsList[i];
        const lenA = dist({ x: a.x1, y: a.y1 }, { x: a.x2, y: a.y2 });
        if (lenA < 3) continue;
        const endsA = [
          { which: '1' as const, p: { x: a.x1, y: a.y1 } },
          { which: '2' as const, p: { x: a.x2, y: a.y2 } },
        ];
        for (let j = i + 1; j < wallsList.length; j++) {
          const b = wallsList[j];
          const lenB = dist({ x: b.x1, y: b.y1 }, { x: b.x2, y: b.y2 });
          if (lenB < 3) continue;
          const ax = (a.x2 - a.x1) / lenA;
          const ay = (a.y2 - a.y1) / lenA;
          const bx = (b.x2 - b.x1) / lenB;
          const by = (b.y2 - b.y1) / lenB;
          // Need roughly perpendicular
          if (Math.abs(ax * bx + ay * by) > 0.4) continue;

          const endsB = [
            { which: '1' as const, p: { x: b.x1, y: b.y1 } },
            { which: '2' as const, p: { x: b.x2, y: b.y2 } },
          ];
          for (const ea of endsA) {
            for (const eb of endsB) {
              if (dist(ea.p, eb.p) > cornerTol) continue;
              // Intersection of infinite centerlines
              const inter = lineIntersectionInfinite(
                { x: a.x1, y: a.y1 },
                { x: a.x2, y: a.y2 },
                { x: b.x1, y: b.y1 },
                { x: b.x2, y: b.y2 }
              );
              if (!inter) continue;
              // Intersection should be near both endpoints
              if (dist(inter, ea.p) > cornerTol * 1.5 || dist(inter, eb.p) > cornerTol * 1.5) {
                continue;
              }

              wallsList[i] =
                ea.which === '1'
                  ? { ...a, x1: inter.x, y1: inter.y }
                  : { ...a, x2: inter.x, y2: inter.y };
              wallsList[j] =
                eb.which === '1'
                  ? { ...b, x1: inter.x, y1: inter.y }
                  : { ...b, x2: inter.x, y2: inter.y };
              joined = true;
              break outer;
            }
          }
        }
      }
    }
  }

  // Drop micro / zero-length walls left by junction noise
  wallsList = wallsList.filter(
    (w) => dist({ x: w.x1, y: w.y1 }, { x: w.x2, y: w.y2 }) > 8
  );

  // Re-attach openings to the nearest segment after splits/merges
  const oldById = new Map(oldWallsSnapshot.map((w) => [w.id, w]));
  const wallOpeningsMap = new Map<string, string[]>();
  for (const w of wallsList) wallOpeningsMap.set(w.id, []);

  const updatedOpenings: Opening[] = [];
  for (const opening of existingOpenings) {
    const oldWall = oldById.get(opening.wallId);
    let worldPos: Point = { x: 0, y: 0 };
    if (oldWall) {
      worldPos = {
        x: oldWall.x1 + (oldWall.x2 - oldWall.x1) * opening.offsetRatio,
        y: oldWall.y1 + (oldWall.y2 - oldWall.y1) * opening.offsetRatio,
      };
    }

    let bestWall: Wall | null = null;
    let bestDist = 40;
    let bestRatio = 0.5;
    for (const w of wallsList) {
      const res = distToSegment(worldPos, { x: w.x1, y: w.y1 }, { x: w.x2, y: w.y2 });
      if (res.distance < bestDist) {
        bestDist = res.distance;
        bestWall = w;
        bestRatio = Math.max(0.05, Math.min(0.95, res.ratio));
      }
    }

    if (bestWall) {
      updatedOpenings.push({
        ...opening,
        wallId: bestWall.id,
        offsetRatio: bestRatio,
      });
      wallOpeningsMap.get(bestWall.id)!.push(opening.id);
    }
  }

  wallsList = wallsList.map((w) => ({
    ...w,
    openings: wallOpeningsMap.get(w.id) || [],
  }));

  // Prefer chain endpoint on an actual wall endpoint near p2
  let bestD = 30;
  for (const w of wallsList) {
    const d1 = dist(p2, { x: w.x1, y: w.y1 });
    const d2 = dist(p2, { x: w.x2, y: w.y2 });
    if (d1 < bestD) {
      bestD = d1;
      chainEndpoint = { x: w.x1, y: w.y1 };
    }
    if (d2 < bestD) {
      bestD = d2;
      chainEndpoint = { x: w.x2, y: w.y2 };
    }
  }

  return {
    walls: wallsList,
    openings: updatedOpenings,
    newChainEndpoint: chainEndpoint,
    newWallCounter: updatedCounter,
  };
}

/**
 * Automatic T-junction wall splitting helper
 */
export function splitIntersectedWalls(
  newWall: { x1: number; y1: number; x2: number; y2: number },
  existingWalls: Wall[],
  wallCounter: number
): { wallsToAdd: Wall[]; wallsToRemoveIds: string[]; newWallCounter: number } {
  let updatedCounter = wallCounter;
  const wallsToAdd: Wall[] = [];
  const wallsToRemoveIds: string[] = [];

  const p1 = { x: newWall.x1, y: newWall.y1 };
  const p2 = { x: newWall.x2, y: newWall.y2 };

  for (const wall of existingWalls) {
    const w1 = { x: wall.x1, y: wall.y1 };
    const w2 = { x: wall.x2, y: wall.y2 };

    const res1 = distToSegment(p1, w1, w2);
    const res2 = distToSegment(p2, w1, w2);

    const isT1 = res1.distance < 4 && res1.ratio > 0.05 && res1.ratio < 0.95;
    const isT2 = res2.distance < 4 && res2.ratio > 0.05 && res2.ratio < 0.95;

    if (isT1 || isT2) {
      const splitPt = isT1 ? res1.projection : res2.projection;
      wallsToRemoveIds.push(wall.id);

      updatedCounter++;
      const wallA: Wall = {
        ...wall,
        id: `wall_${updatedCounter}`,
        label: `Muur ${updatedCounter}`,
        x1: wall.x1,
        y1: wall.y1,
        x2: splitPt.x,
        y2: splitPt.y,
      };

      updatedCounter++;
      const wallB: Wall = {
        ...wall,
        id: `wall_${updatedCounter}`,
        label: `Muur ${updatedCounter}`,
        x1: splitPt.x,
        y1: splitPt.y,
        x2: wall.x2,
        y2: wall.y2,
      };

      wallsToAdd.push(wallA, wallB);
    }
  }

  return { wallsToAdd, wallsToRemoveIds, newWallCounter: updatedCounter };
}
