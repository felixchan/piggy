// A stand-in for the S3 upload backup.sh makes and for its heartbeat, so the
// backup is checked on the Mac with no real key and nothing leaving it.
// Objects land in a local folder.
//
//   node deploy/check/s3-standin.mjs <port> <folder>
//
// Then run backup.sh with PIGGY_S3_ENDPOINT set to http://127.0.0.1:<port>
// (the bucket path style, `PUT /<bucket>/<key>`), any stand-in key, and
// PIGGY_BACKUP_HEARTBEAT set to http://127.0.0.1:<port>/heartbeat
// (deploy/README.md, "Checking the kit"). A put is answered only when it is
// signed as AWS signs (`Authorization: AWS4-HMAC-SHA256 …`) and says how its
// payload is hashed (`x-amz-content-sha256`); the signature itself is not
// checked, since the stand-in holds no key.

import { mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";

const [port, folder] = process.argv.slice(2);
if (!port || !folder) {
  console.error("usage: s3-standin.mjs <port> <folder>");
  process.exit(1);
}
mkdirSync(folder, { recursive: true });

const read = (request) =>
  new Promise((resolve) => {
    const chunks = [];
    request.on("data", (chunk) => chunks.push(chunk));
    request.on("end", () => resolve(Buffer.concat(chunks)));
  });

/** S3's refusal, as XML: its code and its words. */
const refuse = (response, status, code, message) => {
  console.log(`refused ${status} ${code}: ${message}`);
  response.statusCode = status;
  response.setHeader("content-type", "application/xml");
  response.end(
    `<?xml version="1.0" encoding="UTF-8"?>\n<Error><Code>${code}</Code><Message>${message}</Message></Error>`,
  );
};

/** A path-style object: `/<bucket>/<key>`, the key at the bucket's root. */
const objectOf = (url) => /^\/([a-z0-9][a-z0-9.-]{1,61}[a-z0-9])\/([\w.-]+)$/.exec(url);

createServer(async (request, response) => {
  const body = await read(request);
  if (request.url === "/heartbeat") {
    console.log("heartbeat pinged");
    return response.end("ok");
  }
  const object = request.method === "PUT" && objectOf(request.url ?? "");
  if (!object) return refuse(response, 405, "MethodNotAllowed", `${request.method} ${request.url}`);
  if (!request.headers.authorization?.startsWith("AWS4-HMAC-SHA256 ")) {
    return refuse(response, 403, "AccessDenied", "not signed with AWS Signature V4");
  }
  if (!request.headers["x-amz-content-sha256"]) {
    return refuse(response, 400, "InvalidRequest", "missing x-amz-content-sha256");
  }
  const [, bucket, key] = object;
  writeFileSync(join(folder, key), body);
  // The credential's scope (date, region, service), never its key's id.
  const scope = /Credential=[^/]+\/([^,]+)/.exec(request.headers.authorization)?.[1];
  console.log(`PUT /${bucket}/${key}: ${body.length} bytes, signed for ${scope}`);
  response.setHeader("etag", `"standin-${body.length}"`);
  response.end();
}).listen(Number(port), "127.0.0.1", () =>
  console.log(`s3 stand-in on 127.0.0.1:${port}, into ${folder} (pid ${process.pid})`),
);
