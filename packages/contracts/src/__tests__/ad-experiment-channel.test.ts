import { describe, expect, it } from "vitest";
import {
  AD_EXPERIMENT_CHANNELS,
  adExperimentChannel,
  isAdExperimentId,
  TOP_AD_EXPERIMENT,
} from "../monetization.js";

describe("ad experiment channels", () => {
  it("sets no channel until both arms have one", () => {
    expect(adExperimentChannel(TOP_AD_EXPERIMENT, "B")).toBeNull();
    const saved = { ...AD_EXPERIMENT_CHANNELS[TOP_AD_EXPERIMENT] };
    try {
      AD_EXPERIMENT_CHANNELS[TOP_AD_EXPERIMENT].A = "111";
      expect(adExperimentChannel(TOP_AD_EXPERIMENT, "A")).toBeNull();
      AD_EXPERIMENT_CHANNELS[TOP_AD_EXPERIMENT].B = "222";
      expect(adExperimentChannel(TOP_AD_EXPERIMENT, "A")).toBe("111");
      expect(adExperimentChannel(TOP_AD_EXPERIMENT, "B")).toBe("222");
      expect(adExperimentChannel(TOP_AD_EXPERIMENT, "none")).toBeNull();
      expect(adExperimentChannel("other", "A")).toBeNull();
    } finally {
      Object.assign(AD_EXPERIMENT_CHANNELS[TOP_AD_EXPERIMENT], saved);
    }
  });

  it("measures the top-ad test as an ad experiment", () => {
    expect(isAdExperimentId(TOP_AD_EXPERIMENT)).toBe(true);
  });
});
