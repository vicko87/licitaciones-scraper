export type Source = "placsp" | "aggregated" | "minor";

/** A publication notice. `type` e.g. "DOC_CN"; `issueDate` "YYYY-MM-DD". */
export interface Notice {
  type: string;
  issueDate: string;
}

export interface DocRef {
  kind: "PCAP" | "PPT" | "OTHER";
  name: string;
  url: string;
}

export interface Tender {
  /** Atom <id> */
  id: string;
  source: Source;
  /** Atom <updated>, ISO string */
  updated: string;
  fileNumber: string;
  status: string;
  authority: string;
  title: string;
  link: string;
  amountWithoutVat: number | null;
  amountWithVat: number | null;
  estimatedValue: number | null;
  /** CPV codes from the project and its lots, deduped */
  cpvs: string[];
  /** e.g. "6 MON" */
  duration: string | null;
  /** Flattened text of cac:ContractExtension */
  extensions: string | null;
  /** Flattened text of cac:AwardingCriteria */
  awardingCriteria: string | null;
  deadlineDate: string | null;
  deadlineTime: string | null;
  notices: Notice[];
  docs: DocRef[];
}

export interface FeedPage {
  entries: Tender[];
  next: string | null;
  oldestUpdated: string | null;
}
