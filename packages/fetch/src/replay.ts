import { canonicalJson, type Recording } from "@piggy/core";

const where = (url: URL) => `${url.host}${url.pathname}`;

interface Place {
  query: [string, string][];
  /** The body's fields it needs, each as canonical JSON. */
  sent: [string, string][];
  recording: Recording;
}

/** What a request asked: its address, and its body's fields when the body is a JSON object. */
interface Asked {
  url: URL;
  body: Record<string, unknown>;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const bodyOf = async (request: Request): Promise<Record<string, unknown>> => {
  const text = request.body ? await request.text() : "";
  try {
    const parsed: unknown = JSON.parse(text);
    return isObject(parsed) ? parsed : {};
  } catch {
    return {};
  }
};

const carries = (asked: Asked, place: Place) =>
  place.query.every(([name, value]) => asked.url.searchParams.getAll(name).includes(value)) &&
  place.sent.every(
    ([name, value]) => name in asked.body && canonicalJson(asked.body[name]) === value,
  );

const specificity = (place: Place) => place.query.length + place.sent.length;

/** A recording's reply: its JSON body, or its text or bytes as they came, with their content type. */
const reply = (recording: Recording) => {
  const init = { status: recording.status ?? 200, headers: recording.headers };
  const raw = (payload: BodyInit, contentType: string) =>
    new Response(payload, {
      ...init,
      headers: { ...recording.headers, "content-type": contentType },
    });
  if (recording.text !== undefined) return raw(recording.text, recording.contentType);
  if (recording.bytes !== undefined) return raw(recording.bytes, recording.contentType);
  return Response.json(recording.body, init);
};

/**
 * A fetch that answers from recordings and never reaches the network. A
 * request gets the recording at its host and path whose query it carries,
 * and whose `sent` fields its JSON body carries, the most specific first; a
 * recording with neither answers any.
 */
export const replayFetch = (recordings: readonly Recording[]): typeof fetch => {
  const byPlace = new Map<string, Place[]>();
  for (const recording of recordings) {
    const url = new URL(recording.url);
    const places = byPlace.get(where(url)) ?? [];
    const sent = Object.entries(recording.sent ?? {}).map(([name, value]): [string, string] => [
      name,
      canonicalJson(value),
    ]);
    places.push({ query: [...url.searchParams], sent, recording });
    byPlace.set(where(url), places);
  }
  for (const places of byPlace.values()) places.sort((a, b) => specificity(b) - specificity(a));

  return async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    const places = byPlace.get(where(url)) ?? [];
    const body = places.some((p) => p.sent.length > 0) ? await bodyOf(request) : {};
    const place = places.find((p) => carries({ url, body }, p));
    if (!place) throw new Error(`no recording for ${url.host}${url.pathname}${url.search}`);
    return reply(place.recording);
  };
};
