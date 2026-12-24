import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, create } from "react-test-renderer";
import "./helpers/quiet-renderer";

vi.mock("react-native", () => import("./helpers/rn-mock"));
vi.mock("@getpaseo/plugin/client/ui", () => ({
  Icon: (props: Record<string, unknown>) => React.createElement("Icon", props),
  copyText: vi.fn(async () => {}),
  useToast: () => ({ show: vi.fn(), error: vi.fn() }),
  Modal: Object.assign((props: Record<string, unknown>) => React.createElement("HostSheet", props),
    { Content: (props: Record<string, unknown>) => React.createElement("HostSheetContent", props) }),
}));

import { normalizeProvider, ProviderLogo } from "../../client/components/provider-logo";
import { MARK_IDS, MONO_MARKS, seedMarkBitmaps, setMarkLoader } from "../../client/components/marks";
import { MARK_BITMAPS } from "../../server/mark-bitmaps";
import { StyleSheet } from "./helpers/rn-mock";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => {
  setMarkLoader(null);
  delete (globalThis as { __onlyTheBoardMarkBitmaps?: unknown }).__onlyTheBoardMarkBitmaps;
});

it("loads Claude and Oh My Pi on a new mount after an earlier request failed", async () => {
  const load = vi.fn(async (ids: string[]) => Object.fromEntries(ids.map(id => [id, MARK_BITMAPS[id]!])));
  load.mockRejectedValueOnce(new Error("offline"));
  setMarkLoader(load);
  const logos = React.createElement(React.Fragment, null,
    ...["claude", "omp"].map(provider => React.createElement(ProviderLogo, { key: provider, provider, byId: true })),
  );
  let renderer!: ReturnType<typeof create>;
  await act(async () => { renderer = create(logos); });
  expect(renderer.root.findAllByType("Text" as never).map(node => node.children[0])).toEqual(["C", "O"]);
  expect(load).toHaveBeenCalledTimes(1);
  act(() => renderer.unmount());
  await act(async () => { renderer = create(logos); });
  expect(load).toHaveBeenCalledTimes(2);
  expect(renderer.root.findAllByType("Image" as never).map(node => node.props.source.uri)).toEqual([
    MARK_BITMAPS["lobe:claude"], MARK_BITMAPS["provider:omp-color"],
  ]);
  act(() => renderer.unmount());
});

it("keeps the bundled family mark on hosts without ProviderIcon", () => {
  seedMarkBitmaps(MARK_BITMAPS);
  let renderer!: ReturnType<typeof create>;
  act(() => {
    renderer = create(React.createElement(ProviderLogo, { provider: "codex-work", byId: true, color: "#333" }));
  });
  const image = renderer.root.findByType("Image" as never);
  expect(image.props.source.uri).toBe(MARK_BITMAPS["lobe:codex"]);
  expect(StyleSheet.flatten(image.props.style).tintColor).toBe("#333");
  act(() => renderer.unmount());
});

describe("Pi provider mark", () => {
  it.each([
    ["pi", "pi"], ["Pi", "pi"], ["pi-acp", "pi"],
    ["omp", "omp"], ["oh-my-pi", "omp"], ["Oh My Pi", "omp"],
    ["copilot", "copilot"], ["github-copilot", "copilot"],
    ["kiro", "kiro"], ["kiro-acp", "kiro"],
  ])("normalizes %s to %s", (input, expected) => {
    expect(normalizeProvider(input)).toBe(expected);
  });

});
