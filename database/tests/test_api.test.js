import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, before, beforeEach, describe, it } from "node:test";

import { createServer } from "../app.js";
import { DatabaseConfig } from "../config.js";
import { RoadNetwork } from "../routing/road_graph.js";
import { GoogleOAuthService } from "../services/google_oauth_service.js";

describe("ApiIntegrationTests", () => {
  let sharedNetwork;
  let tmpDir;
  let server;
  let baseUrl;

  let latestNonce = null;

  before(() => {
    const cfg = new DatabaseConfig();
    sharedNetwork = RoadNetwork.fromTilesAndBlocks(cfg.tilesZ17Dir, cfg.blocksDir);
  });

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "bound-api-test-"));
    const dbPath = path.join(tmpDir, "api_test.db");
    const cfg = new DatabaseConfig({
      dbPath,
      host: "127.0.0.1",
      port: 0,
      scryptN: 1 << 10,
    });
    const oauthMock = new GoogleOAuthService({
      clientId: "test-client-id",
      clientSecret: "test-client-secret",
      cookieSecret: "test-cookie-secret",
      oauthClient: {
        verifyIdToken: async () => ({
          getPayload: () => ({
            sub: "google-sub-ca-w1",
            email: "caw1@gmail.com",
            email_verified: true,
            name: "CA W1",
            picture: "https://lh3.googleusercontent.com/w1.png",
            nonce: latestNonce,
          }),
        }),
      },
      fetchImpl: async () => ({
        ok: true,
        json: async () => ({ id_token: "mock-id-token" }),
      }),
    });
    server = createServer(cfg, {
      roadNetwork: sharedNetwork,
      googleOAuthService: oauthMock,
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterEach(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
      server = null;
    }
    if (tmpDir) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
      tmpDir = null;
    }
  });

  function makeClient() {
    const cookies = new Map();

    return async (method, reqPath, body = null) => {
      const headers = {};
      if (body !== null) {
        headers["Content-Type"] = "application/json";
      }
      if (cookies.size > 0) {
        headers.Cookie = Array.from(cookies.entries())
          .map(([k, v]) => `${k}=${v}`)
          .join("; ");
      }

      const resp = await fetch(`${baseUrl}${reqPath}`, {
        method,
        headers,
        body: body !== null ? JSON.stringify(body) : undefined,
      });

      const setCookies =
        typeof resp.headers.getSetCookie === "function"
          ? resp.headers.getSetCookie()
          : [];
      for (const sc of setCookies) {
        const kv = sc.split(";")[0];
        const eq = kv.indexOf("=");
        if (eq > 0) {
          const name = kv.slice(0, eq).trim();
          const val = kv.slice(eq + 1).trim();
          if (val) cookies.set(name, val);
          else cookies.delete(name);
        }
      }

      const data = await resp.json();
      return [resp.status, data];
    };
  }

  it("enforces supervisor/worker RBAC, routes, waste types, and account resets", async () => {
    const anon = makeClient();
    const [healthStatus, health] = await anon("GET", "/api/health");
    assert.equal(healthStatus, 200);
    assert.equal(health.ok, true);

    assert.equal((await anon("GET", "/api/workers"))[0], 401);
    const [meStatus, me] = await anon("GET", "/api/auth/me");
    assert.equal(meStatus, 200);
    assert.equal(me.user, null);

    const sup = makeClient();
    const [supLoginStatus, supLogin] = await sup("POST", "/api/auth/login", {
      username: "supervisor",
      password: "supervisor123",
    });
    assert.equal(supLoginStatus, 200);
    assert.equal(supLogin.user.role, "supervisor");

    const [wStatus, wData] = await sup("GET", "/api/workers");
    assert.equal(wStatus, 200);
    assert.equal(wData.workers.length, 64);
    const caW1 = wData.workers.find((w) => w.code === "CA-W1");

    const [renameStatus, renamed] = await sup("PATCH", `/api/workers/${caW1.id}`, {
      name: "Amit Sen",
    });
    assert.equal(renameStatus, 200);
    assert.equal(renamed.worker.name, "Amit Sen");

    const [mismatchStatus, mismatchErr] = await sup("POST", "/api/assignments/batch", {
      action: "assign",
      workerId: caW1.id,
      items: [{ tag: "FR - 001", block: "FR" }],
    });
    assert.equal(mismatchStatus, 400);
    assert.match(mismatchErr.error, /belongs to block/);

    const items101 = Array.from({ length: 101 }, (_, i) => ({
      tag: `CA - ${String(i + 1).padStart(3, "0")}`,
      block: "CA",
    }));
    const [capStatus, capErr] = await sup("POST", "/api/assignments/batch", {
      action: "assign",
      workerId: caW1.id,
      items: items101,
    });
    assert.equal(capStatus, 409);
    assert.match(capErr.error, /Draw a smaller fence/);

    const items5 = Array.from({ length: 5 }, (_, i) => ({
      tag: `CA - ${String(i + 1).padStart(3, "0")}`,
      block: "CA",
    }));
    const [assignStatus, assignRes] = await sup("POST", "/api/assignments/batch", {
      action: "assign",
      workerId: caW1.id,
      items: items5,
    });
    assert.equal(assignStatus, 200);
    assert.equal(assignRes.assigned_count, 5);

    const [supRouteStatus, supRoute] = await sup(
      "GET",
      `/api/route?workerId=${caW1.id}`
    );
    assert.equal(supRouteStatus, 200);
    assert.equal(supRoute.stopCount, 5);
    assert.ok(supRoute.totalDistanceMeters > 0);

    const wrk = makeClient();
    const [wLoginStatus, wLogin] = await wrk("POST", "/api/auth/login", {
      username: "ca-w1",
      password: "worker123",
    });
    assert.equal(wLoginStatus, 200);
    assert.equal(wLogin.user.role, "worker");
    assert.equal(wLogin.user.display_name, "Amit Sen");

    const [wListStatus, wList] = await wrk("GET", "/api/workers");
    assert.equal(wListStatus, 200);
    assert.equal(wList.workers.length, 1);
    assert.equal(wList.workers[0].id, caW1.id);

    const [wAsnStatus, wAsn] = await wrk("GET", "/api/assignments");
    assert.equal(wAsnStatus, 200);
    assert.equal(wAsn.assignments.length, 5);

    const sampleImg = "data:image/png;base64,iVBORw0KGgo=";
    const [profStatus, profData] = await wrk("PATCH", "/api/auth/profile", {
      contactNo: "+91 98765 43210",
      avatarUrl: sampleImg,
    });
    assert.equal(profStatus, 200);
    assert.equal(profData.user.contact_no, "+91 98765 43210");
    assert.equal(profData.user.avatar_url, sampleImg);

    const [badProfStatus] = await wrk("PATCH", "/api/auth/profile", {
      contactNo: "bad!",
    });
    assert.equal(badProfStatus, 400);

    const [supWorkersAfterStatus, supWorkersAfter] = await sup("GET", "/api/workers?block=CA");
    assert.equal(supWorkersAfterStatus, 200);
    const updatedCaW1 = supWorkersAfter.workers.find((w) => w.id === caW1.id);
    assert.equal(updatedCaW1.contact_no, "+91 98765 43210");
    assert.equal(updatedCaW1.avatar_url, sampleImg);

    assert.equal((await wrk("GET", "/api/accounts/workers"))[0], 403);
    assert.equal(
      (
        await wrk("POST", "/api/assignments/batch", {
          action: "assign",
          workerId: caW1.id,
          items: [],
        })
      )[0],
      403
    );
    assert.equal(
      (await wrk("DELETE", `/api/assignments/${encodeURIComponent("CA - 001")}`))[0],
      403
    );

    assert.equal(
      (
        await wrk("PATCH", `/api/assignments/${encodeURIComponent("CA - 200")}`, {
          status: "completed",
        })
      )[0],
      403
    );

    const encodedTag = encodeURIComponent("CA - 001");
    const [patchStatus, patched] = await wrk(
      "PATCH",
      `/api/assignments/${encodedTag}`,
      { status: "completed", wasteType: "dry", notes: "Gate verified" }
    );
    assert.equal(patchStatus, 200);
    assert.equal(patched.assignment.status, "completed");
    assert.equal(patched.assignment.waste_type, "dry");

    const [badWasteStatus, badWaste] = await wrk(
      "PATCH",
      `/api/assignments/${encodedTag}`,
      { wasteType: "organic" }
    );
    assert.equal(badWasteStatus, 400);
    assert.match(badWaste.error, /Invalid wasteType/);

    const [bothStatus, patchedBoth] = await wrk(
      "PATCH",
      `/api/assignments/${encodedTag}`,
      { wasteType: "both" }
    );
    assert.equal(bothStatus, 200);
    assert.equal(patchedBoth.assignment.status, "completed");
    assert.equal(patchedBoth.assignment.waste_type, "both");

    const [wRouteStatus, wRoute] = await wrk("GET", "/api/route");
    assert.equal(wRouteStatus, 200);
    assert.equal(wRoute.stopCount, 4);
    assert.ok(!wRoute.orderedTags.includes("CA - 001"));

    const [wRouteAllStatus, wRouteAll] = await wrk(
      "GET",
      "/api/route?includeCompleted=true"
    );
    assert.equal(wRouteAllStatus, 200);
    assert.equal(wRouteAll.stopCount, 5);

    const [acctsStatus, accts] = await sup("GET", "/api/accounts/workers?block=CA");
    assert.equal(acctsStatus, 200);
    assert.equal(accts.accounts.length, 5);
    const w1Acct = accts.accounts.find((a) => a.username === "ca-w1");
    assert.equal(w1Acct.completed_count, 1);

    const [resetStatus] = await sup(
      "PATCH",
      `/api/accounts/workers/${w1Acct.id}`,
      { password: "reset999", email: "caw1@gmail.com" }
    );
    assert.equal(resetStatus, 200);
    assert.equal((await wrk("GET", "/api/workers"))[0], 401);

    const startResp = await fetch(
      `${baseUrl}/api/auth/google/start?redirect=/worker/ca-w1&expected=ca-w1`,
      { redirect: "manual" }
    );
    assert.equal(startResp.status, 302);
    const locationHdr = startResp.headers.get("location");
    assert.ok(locationHdr.startsWith("https://accounts.google.com/o/oauth2/v2/auth?"));
    const authUrl = new URL(locationHdr);
    latestNonce = authUrl.searchParams.get("nonce");
    const oauthState = authUrl.searchParams.get("state");
    const stateSetCookie = startResp.headers.getSetCookie()[0].split(";")[0];

    const cbResp = await fetch(
      `${baseUrl}/api/auth/google/callback?code=mock-code&state=${encodeURIComponent(oauthState)}`,
      {
        redirect: "manual",
        headers: { Cookie: stateSetCookie },
      }
    );
    assert.equal(cbResp.status, 302);
    assert.equal(cbResp.headers.get("location"), "/worker/ca-w1");
    const sessionCookie = cbResp.headers
      .getSetCookie()
      .find((c) => c.startsWith("bound_session="))
      .split(";")[0];

    const meResp = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: sessionCookie },
    });
    const meJson = await meResp.json();
    assert.equal(meJson.user.username, "ca-w1");
    assert.equal(meJson.user.email, "caw1@gmail.com");
    assert.equal(meJson.user.has_google, true);
  });
});
