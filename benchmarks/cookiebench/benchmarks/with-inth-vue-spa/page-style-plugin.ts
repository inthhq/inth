import { pageCSS } from "@cookiebench/fixture-support/page";
import type { Plugin } from "vite";

export function pageStylePlugin(): Plugin {
  return {
    name: "cookiebench:page-style",
    transformIndexHtml(html) {
      return html.replace("</head>", `<style>${pageCSS}</style></head>`);
    },
  };
}
