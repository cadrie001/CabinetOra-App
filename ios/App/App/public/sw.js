/**
 * Copyright 2018 Google Inc. All Rights Reserved.
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *     http://www.apache.org/licenses/LICENSE-2.0
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// If the loader is already loaded, just stop.
if (!self.define) {
  let registry = {};

  // Used for `eval` and `importScripts` where we can't get script URL by other means.
  // In both cases, it's safe to use a global var because those functions are synchronous.
  let nextDefineUri;

  const singleRequire = (uri, parentUri) => {
    uri = new URL(uri + ".js", parentUri).href;
    return registry[uri] || (
      
        new Promise(resolve => {
          if ("document" in self) {
            const script = document.createElement("script");
            script.src = uri;
            script.onload = resolve;
            document.head.appendChild(script);
          } else {
            nextDefineUri = uri;
            importScripts(uri);
            resolve();
          }
        })
      
      .then(() => {
        let promise = registry[uri];
        if (!promise) {
          throw new Error(`Module ${uri} didn’t register its module`);
        }
        return promise;
      })
    );
  };

  self.define = (depsNames, factory) => {
    const uri = nextDefineUri || ("document" in self ? document.currentScript.src : "") || location.href;
    if (registry[uri]) {
      // Module is already loading or loaded.
      return;
    }
    let exports = {};
    const require = depUri => singleRequire(depUri, uri);
    const specialDeps = {
      module: { uri },
      exports,
      require
    };
    registry[uri] = Promise.all(depsNames.map(
      depName => specialDeps[depName] || require(depName)
    )).then(deps => {
      factory(...deps);
      return exports;
    });
  };
}
define(['./workbox-aeb6ecaf'], (function (workbox) { 'use strict';

  self.skipWaiting();
  workbox.clientsClaim();
  /**
   * The precacheAndRoute() method efficiently caches and responds to
   * requests for URLs in the manifest.
   * See https://goo.gl/S9QRab
   */
  workbox.precacheAndRoute([{
    "url": "pwa-maskable-512x512.png",
    "revision": "5b8fd32cddc86abb15ee718d71cbec35"
  }, {
    "url": "pwa-512x512.png",
    "revision": "bcda360c5a558f36ef916ce3de2a4613"
  }, {
    "url": "pwa-192x192.png",
    "revision": "88212b6625977966e8d7307d9c391aef"
  }, {
    "url": "index.html",
    "revision": "630c5b8e3e12b01bf6ca2e693b29f859"
  }, {
    "url": "icon.svg",
    "revision": "80c2bcb66be2cf0ca8fdd2ae5917484a"
  }, {
    "url": "cabinetora-logo.png",
    "revision": "b2e2e6ab1318f177d093d80392219815"
  }, {
    "url": "cabinetora-icon.png",
    "revision": "56bb96e98f7d1d3caece73ca81162674"
  }, {
    "url": "apple-touch-icon.png",
    "revision": "6df134efa04f182a5fe9d14515b0f41d"
  }, {
    "url": "assets/workbox-window.prod.es5-Bd17z0YL.js",
    "revision": null
  }, {
    "url": "assets/web-ClbgKEYl.js",
    "revision": null
  }, {
    "url": "assets/web-Bh3iNdDe.js",
    "revision": null
  }, {
    "url": "assets/web-BEfAMWGZ.js",
    "revision": null
  }, {
    "url": "assets/purify.es-BQJV6A36.js",
    "revision": null
  }, {
    "url": "assets/plus-jakarta-sans-vietnamese-600-normal-Y4VTTRme.woff2",
    "revision": null
  }, {
    "url": "assets/plus-jakarta-sans-vietnamese-600-normal-5YsyKbU1.woff",
    "revision": null
  }, {
    "url": "assets/plus-jakarta-sans-vietnamese-500-normal-DiU8zqi-.woff2",
    "revision": null
  }, {
    "url": "assets/plus-jakarta-sans-vietnamese-500-normal-CvE5C8T-.woff",
    "revision": null
  }, {
    "url": "assets/plus-jakarta-sans-vietnamese-400-normal-Cg2kxhWu.woff2",
    "revision": null
  }, {
    "url": "assets/plus-jakarta-sans-vietnamese-400-normal-B8TCSmUq.woff",
    "revision": null
  }, {
    "url": "assets/plus-jakarta-sans-latin-ext-600-normal-DQgPU_Cg.woff2",
    "revision": null
  }, {
    "url": "assets/plus-jakarta-sans-latin-ext-600-normal-B0WRRYJ1.woff",
    "revision": null
  }, {
    "url": "assets/plus-jakarta-sans-latin-ext-500-normal-CqEEAICU.woff",
    "revision": null
  }, {
    "url": "assets/plus-jakarta-sans-latin-ext-500-normal-9VZagAe1.woff2",
    "revision": null
  }, {
    "url": "assets/plus-jakarta-sans-latin-ext-400-normal-D127hM_v.woff2",
    "revision": null
  }, {
    "url": "assets/plus-jakarta-sans-latin-ext-400-normal-2ppkqaOR.woff",
    "revision": null
  }, {
    "url": "assets/plus-jakarta-sans-latin-600-normal-DLTa1BUW.woff2",
    "revision": null
  }, {
    "url": "assets/plus-jakarta-sans-latin-600-normal-BR_Ojra4.woff",
    "revision": null
  }, {
    "url": "assets/plus-jakarta-sans-latin-500-normal-DYtqi0QS.woff",
    "revision": null
  }, {
    "url": "assets/plus-jakarta-sans-latin-500-normal-Bf-nb4oT.woff2",
    "revision": null
  }, {
    "url": "assets/plus-jakarta-sans-latin-400-normal-Dhut76fR.woff2",
    "revision": null
  }, {
    "url": "assets/plus-jakarta-sans-latin-400-normal-BDKaGhyp.woff",
    "revision": null
  }, {
    "url": "assets/outfit-latin-ext-700-normal-fjS8-Gm7.woff",
    "revision": null
  }, {
    "url": "assets/outfit-latin-ext-700-normal-CI4iH74K.woff2",
    "revision": null
  }, {
    "url": "assets/outfit-latin-ext-600-normal-CWJcPgd7.woff",
    "revision": null
  }, {
    "url": "assets/outfit-latin-ext-600-normal-B85nYjL1.woff2",
    "revision": null
  }, {
    "url": "assets/outfit-latin-ext-500-normal-zeox_O30.woff2",
    "revision": null
  }, {
    "url": "assets/outfit-latin-ext-500-normal-DrCvqoFD.woff",
    "revision": null
  }, {
    "url": "assets/outfit-latin-700-normal-D4itBLBr.woff",
    "revision": null
  }, {
    "url": "assets/outfit-latin-700-normal-Cu9v6i1X.woff2",
    "revision": null
  }, {
    "url": "assets/outfit-latin-600-normal-BEfTtDA7.woff",
    "revision": null
  }, {
    "url": "assets/outfit-latin-600-normal-B7SfZ07L.woff2",
    "revision": null
  }, {
    "url": "assets/outfit-latin-500-normal-DKnIMDSk.woff2",
    "revision": null
  }, {
    "url": "assets/outfit-latin-500-normal-ClnHRwRh.woff",
    "revision": null
  }, {
    "url": "assets/main-DV19m8Mx.css",
    "revision": null
  }, {
    "url": "assets/main-B9_omNZl.js",
    "revision": null
  }, {
    "url": "assets/jetbrains-mono-vietnamese-500-normal-DNRqzVM1.woff",
    "revision": null
  }, {
    "url": "assets/jetbrains-mono-vietnamese-400-normal-CqNFfHCs.woff",
    "revision": null
  }, {
    "url": "assets/jetbrains-mono-latin-ext-500-normal-ckzbgY84.woff",
    "revision": null
  }, {
    "url": "assets/jetbrains-mono-latin-ext-500-normal-Cut-4mMH.woff2",
    "revision": null
  }, {
    "url": "assets/jetbrains-mono-latin-ext-400-normal-fXTG6kC5.woff",
    "revision": null
  }, {
    "url": "assets/jetbrains-mono-latin-ext-400-normal-Bc8Ftmh3.woff2",
    "revision": null
  }, {
    "url": "assets/jetbrains-mono-latin-500-normal-CJOVTJB7.woff",
    "revision": null
  }, {
    "url": "assets/jetbrains-mono-latin-500-normal-BWZEU5yA.woff2",
    "revision": null
  }, {
    "url": "assets/jetbrains-mono-latin-400-normal-V6pRDFza.woff2",
    "revision": null
  }, {
    "url": "assets/jetbrains-mono-latin-400-normal-6-qcROiO.woff",
    "revision": null
  }, {
    "url": "assets/jetbrains-mono-greek-500-normal-JpySY46c.woff2",
    "revision": null
  }, {
    "url": "assets/jetbrains-mono-greek-500-normal-D7SFKleX.woff",
    "revision": null
  }, {
    "url": "assets/jetbrains-mono-greek-400-normal-C190GLew.woff2",
    "revision": null
  }, {
    "url": "assets/jetbrains-mono-greek-400-normal-B9oWc5Lo.woff",
    "revision": null
  }, {
    "url": "assets/jetbrains-mono-cyrillic-500-normal-DmUKJPL_.woff2",
    "revision": null
  }, {
    "url": "assets/jetbrains-mono-cyrillic-500-normal-DJqRU3vO.woff",
    "revision": null
  }, {
    "url": "assets/jetbrains-mono-cyrillic-400-normal-ugxPyKxw.woff",
    "revision": null
  }, {
    "url": "assets/jetbrains-mono-cyrillic-400-normal-BEIGL1Tu.woff2",
    "revision": null
  }, {
    "url": "assets/index.es-BWU79Ut1.js",
    "revision": null
  }, {
    "url": "assets/html2canvas-CK_3VCEn.js",
    "revision": null
  }, {
    "url": "assets/aistudio/pgbison_formica_lifeseal_worktops_7fa75ff0.json",
    "revision": null
  }, {
    "url": "assets/aistudio/pgbison_colour_library_b78926de.json",
    "revision": null
  }, {
    "url": "assets/aistudio/a_clean_vector_style_logo_image_on_a_transparent_b_ad2d8036.png",
    "revision": null
  }, {
    "url": "assets/aistudio/a_clean_transparent_background_logo_brand_image_wi_7460183e.png",
    "revision": null
  }, {
    "url": "apple-touch-icon.png",
    "revision": "6df134efa04f182a5fe9d14515b0f41d"
  }, {
    "url": "icon.svg",
    "revision": "80c2bcb66be2cf0ca8fdd2ae5917484a"
  }, {
    "url": "pwa-192x192.png",
    "revision": "88212b6625977966e8d7307d9c391aef"
  }, {
    "url": "pwa-512x512.png",
    "revision": "bcda360c5a558f36ef916ce3de2a4613"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "5b8fd32cddc86abb15ee718d71cbec35"
  }, {
    "url": "manifest.webmanifest",
    "revision": "bffb8671323dbe7ff15eb30bf12f2953"
  }], {});
  workbox.cleanupOutdatedCaches();
  workbox.registerRoute(new workbox.NavigationRoute(workbox.createHandlerBoundToURL("index.html"), {
    denylist: [/^\/api\//, /^\/admin/, /^\/support/]
  }));
  workbox.registerRoute(/^\/api\//, new workbox.NetworkOnly(), 'GET');

}));
