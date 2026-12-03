import { jest } from "@jest/globals";
import { PWA_NO_CACHE_FILES, setSpaCacheHeaders } from "../../../src/common/utils/spaCache.utils.js";

const fakeRes = () => ({ setHeader: jest.fn() });

describe("spaCache.utils", () => {
  it.each(PWA_NO_CACHE_FILES)("sirve %s con no-cache", (name) => {
    const res = fakeRes();
    setSpaCacheHeaders(res, `/srv/app/client/dist/${name}`);
    expect(res.setHeader).toHaveBeenCalledWith("Cache-Control", "no-cache");
  });

  it("incluye el service worker, su registro, el manifest y el script de push", () => {
    expect(PWA_NO_CACHE_FILES).toEqual(["sw.js", "registerSW.js", "manifest.webmanifest", "push-sw.js"]);
  });

  it.each(["/srv/app/client/dist/assets/index-abc123.js", "/srv/app/client/dist/index.html", "/srv/app/client/dist/assets/sw.js.map", "/srv/app/client/dist/images/pwa-192x192.png"])(
    "no toca %s",
    (filePath) => {
      const res = fakeRes();
      setSpaCacheHeaders(res, filePath);
      expect(res.setHeader).not.toHaveBeenCalled();
    }
  );
});
