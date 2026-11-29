// deno-lint-ignore-file no-explicit-any
/**
 * Dynamic schema contract for the service-role Edge Function client.
 *
 * The application-generated Database type covers the client-facing tables,
 * while the Edge Functions intentionally operate on additional legacy and
 * operational tables created across migration families. Until a single
 * canonical SQL-generated schema is adopted, this edge-only shape allows
 * runtime-validated service operations without weakening the web client's
 * generated Database type.
 *
 * Row values are intentionally dynamic; authorization, table names and
 * mutation payloads are validated by the individual handler and database
 * constraints/RPCs. Keep this file isolated from frontend imports.
 */
// Supabase's generic schema contract requires any at this dynamic table boundary;
// handler inputs and outputs are validated at runtime before privileged queries.
type EdgeRow = Record<string, any>;

type EdgeTable = {
  Row: EdgeRow;
  Insert: EdgeRow;
  Update: EdgeRow;
  Relationships: [];
};

type EdgeFunction = {
  Args: Record<string, any>;
  Returns: any;
};

export type EdgeDatabase = {
  public: {
    Tables: Record<string, EdgeTable>;
    Views: Record<string, EdgeTable>;
    Functions: Record<string, EdgeFunction>;
    Enums: Record<string, string>;
    CompositeTypes: Record<string, EdgeRow>;
  };
};
