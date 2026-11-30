// The contract of a property's definition in the model git (UX-P20A). Written by the orchestrator; property-source.ts implements it.

export interface PropertySource {
  profileId: string;
  name: string;
  /** the profile file, repo-relative */
  path: string;
  /** 1-based line of the property's "name": "<name>" in the file text — the first one after the line that holds "properties";
   *  absent when the text is not given or has no such line */
  line?: number;
  /** JSON.stringify(the property, null, 2) */
  json: string;
  /** the profile's constraints (rules) that read the property: some "attr" under require or when equals its name, or some "attrs"
   *  list there contains it; in constraint order */
  rules: { name: string; json: string }[];
}
