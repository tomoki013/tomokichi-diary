import { describe, expect, it } from "vitest";
import {
  AD_EXPERIMENT_CHANNELS,
  ANCHOR_AD_EXPERIMENT,
  adExperimentChannel,
  isAdExperimentId,
  TOP_AD_EXPERIMENT,
} from "../monetization.js";

describe("ad experiment channels", () => {
  it("sets each arm's channel", () => {
    expect(adExperimentChannel(ANCHOR_AD_EXPERIMENT, "A")).toBe("3764011728");
    expect(adExperimentChannel(ANCHOR_AD_EXPERIMENT, "B")).toBe("2450930052");
    expect(adExperimentChannel(TOP_AD_EXPERIMENT, "A")).toBe("6825289339");
    expect(adExperimentChannel(TOP_AD_EXPERIMENT, "B")).toBe("6434794138");
    expect(adExperimentChannel(TOP_AD_EXPERIMENT, "none")).toBeNull();
    expect(adExperimentChannel("other", "A")).toBeNull();
  });

  it("sets no channel while either arm has none", () => {
    const saved = { ...AD_EXPERIMENT_CHANNELS[TOP_AD_EXPERIMENT] };
    try {
      AD_EXPERIMENT_CHANNELS[TOP_AD_EXPERIMENT].B = "";
      expect(adExperimentChannel(TOP_AD_EXPERIMENT, "A")).toBeNull();
      expect(adExperimentChannel(TOP_AD_EXPERIMENT, "B")).toBeNull();
    } finally {
      Object.assign(AD_EXPERIMENT_CHANNELS[TOP_AD_EXPERIMENT], saved);
    }
  });

  it("measures the top-ad test as an ad experiment", () => {
    expect(isAdExperimentId(TOP_AD_EXPERIMENT)).toBe(true);
  });
});
