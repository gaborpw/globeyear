// Type declarations for the three CommonJS libraries that ship none (no @types are installed, and none may be added).
// Only the functions src/compile.ts and its tests call are declared, each as loosely as the data they handle.
declare module "mapshaper" {
  const mapshaper: {
    /** Runs a command line over in-memory files: `input` maps a file name to its text, and the result maps each output name to its content. */
    applyCommands(commands: string, input?: Record<string, string>): Promise<Record<string, string | Uint8Array>>;
  };
  export default mapshaper;
}

declare module "topojson-client" {
  type Geometry = { type: string; arcs?: unknown; properties?: Record<string, unknown> | null; geometries?: Geometry[]; id?: unknown };
  export type Topology = { type: "Topology"; objects: Record<string, Geometry>; arcs: number[][][]; transform?: { scale: number[]; translate: number[] }; bbox?: number[] };
  export function merge(topology: Topology, objects: Geometry[]): { type: "MultiPolygon"; coordinates: number[][][][] };
  export function neighbors(objects: Geometry[]): number[][];
  export function feature(topology: Topology, object: Geometry): import("geojson").Feature | import("geojson").FeatureCollection;
}

declare module "topojson-server" {
  export function topology(objects: Record<string, import("geojson").FeatureCollection>, quantization?: number): import("topojson-client").Topology;
}
