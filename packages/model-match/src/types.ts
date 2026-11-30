// The contract of the pattern part of model-match. Written by the orchestrator; patterns.ts implements it.

/** one subject/topic pattern the model declares, e.g. "factory.{site}.{machine}.telemetry.{attr}" */
export interface SubjectPattern {
  pattern: string;
  /** "." for NATS / Kafka subjects, "/" for MQTT topics */
  separator: '.' | '/';
  delivery: 'telemetry' | 'transactional';
  /** "ot" or "it" from the convention's world; routes are "ot" */
  world: 'ot' | 'it';
  /** the JetStream stream of this delivery, when the file names one */
  stream?: string;
  /** the model file that declares it */
  file: string;
  /** a route's machineId: the pattern applies to this machine only */
  machine?: string;
  /** the route's or the convention's sink.connectionRef */
  connectionRef?: string;
  /** UX-G1 (0.2.13): a pattern of the PREVIOUS subject form of the convention (model git history): the commit that changed it, its
   *  time (ISO UTC) and the convention version of that state */
  previous?: { changedIn: string; until: string; version: string };
}

export interface PatternMatch {
  pattern: SubjectPattern;
  /** placeholder name → topic level, e.g. { site: "werk1", machine: "sgm-004", attr: "mouldTempC" } */
  tokens: Record<string, string>;
}
