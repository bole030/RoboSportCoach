// src/poses.ts

export interface Point3D {
  x: number;
  y: number;
  z: number;
  visibility?: number;
}

export interface TrackedLandmarks {
  [key: string]: Point3D;
  rShoulder: Point3D;
  lShoulder: Point3D;
  rElbow: Point3D;
  lElbow: Point3D;
  rWrist: Point3D;
  lWrist: Point3D;
  rHip: Point3D;
  lHip: Point3D;
  rKnee: Point3D;
  lKnee: Point3D;
}
