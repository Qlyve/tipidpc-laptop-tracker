import type {
  SheetIndexResponse,
  UpsertBenchmarksRequest,
  UpsertBenchmarksResponse,
  UpsertListingsRequest,
  UpsertListingsResponse
} from "../shared/types";

export interface SheetsClient {
  fetchSheetIndex(webAppUrl: string, token: string): Promise<SheetIndexResponse>;
  upsertListings(
    webAppUrl: string,
    request: UpsertListingsRequest
  ): Promise<UpsertListingsResponse>;
  upsertBenchmarks(
    webAppUrl: string,
    request: UpsertBenchmarksRequest
  ): Promise<UpsertBenchmarksResponse>;
}

function validateWebAppUrl(webAppUrl: string): URL {
  const trimmed = webAppUrl.trim();
  if (!trimmed) {
    throw new Error("Apps Script Web App URL is required");
  }
  try {
    return new URL(trimmed);
  } catch {
    throw new Error(`Invalid Apps Script Web App URL: ${webAppUrl}`);
  }
}

async function parseJsonResponse<T>(
  response: Response,
  context: string
): Promise<T> {
  if (!response.ok) {
    throw new Error(`${context} failed with HTTP ${response.status}`);
  }

  let data: unknown;
  try {
    data = await response.json();
  } catch (error) {
    throw new Error(
      `${context} returned invalid JSON: ${
        error instanceof Error ? error.message : String(error)
      }`
    );
  }

  if (
    !data ||
    typeof data !== "object" ||
    typeof (data as { ok?: unknown }).ok !== "boolean"
  ) {
    throw new Error(`${context} returned malformed JSON response`);
  }

  return data as T;
}

export async function fetchSheetIndex(
  webAppUrl: string,
  token: string,
  fetchFn: typeof fetch = globalThis.fetch.bind(globalThis)
): Promise<SheetIndexResponse> {
  const url = validateWebAppUrl(webAppUrl);
  url.searchParams.set("action", "index");
  url.searchParams.set("token", token);

  const response = await fetchFn(url.toString(), {
    method: "GET",
    redirect: "follow"
  });

  return parseJsonResponse<SheetIndexResponse>(response, "Sheets index request");
}

export async function upsertListings(
  webAppUrl: string,
  request: UpsertListingsRequest,
  fetchFn: typeof fetch = globalThis.fetch.bind(globalThis)
): Promise<UpsertListingsResponse> {
  const url = validateWebAppUrl(webAppUrl);

  const response = await fetchFn(url.toString(), {
    method: "POST",
    headers: {
      "Content-Type": "text/plain;charset=utf-8"
    },
    body: JSON.stringify(request),
    redirect: "follow"
  });

  return parseJsonResponse<UpsertListingsResponse>(
    response,
    "Sheets upsert_listings request"
  );
}

export async function upsertBenchmarks(
  webAppUrl: string,
  request: UpsertBenchmarksRequest,
  fetchFn: typeof fetch = globalThis.fetch.bind(globalThis)
): Promise<UpsertBenchmarksResponse> {
  const url = validateWebAppUrl(webAppUrl);

  const response = await fetchFn(url.toString(), {
    method: "POST",
    headers: {
      "Content-Type": "text/plain;charset=utf-8"
    },
    body: JSON.stringify(request),
    redirect: "follow"
  });

  return parseJsonResponse<UpsertBenchmarksResponse>(
    response,
    "Sheets upsert_benchmarks request"
  );
}

export function createSheetsClient(
  fetchFn: typeof fetch = globalThis.fetch.bind(globalThis)
): SheetsClient {
  return {
    fetchSheetIndex: (webAppUrl, token) =>
      fetchSheetIndex(webAppUrl, token, fetchFn),
    upsertListings: (webAppUrl, request) =>
      upsertListings(webAppUrl, request, fetchFn),
    upsertBenchmarks: (webAppUrl, request) =>
      upsertBenchmarks(webAppUrl, request, fetchFn)
  };
}
