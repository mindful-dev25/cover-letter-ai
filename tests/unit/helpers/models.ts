const yes = { supported: true };
const no = { supported: false };

/** One model as Claude's Models API lists it. */
export const listed = (id: string, label: string, released: string, other: object = {}) => ({
  id,
  display_name: `Claude ${label}`,
  created_at: `${released}T00:00:00Z`,
  lifecycle: "active",
  capabilities: {
    structured_outputs: yes,
    effort: { supported: true, low: yes, medium: yes, high: yes, xhigh: yes, max: yes },
  },
  ...other,
});

export const noJson = {
  capabilities: {
    structured_outputs: no,
    effort: { supported: true, low: yes, medium: yes, high: yes },
  },
};
export const noEffort = {
  capabilities: {
    structured_outputs: yes,
    effort: { supported: false, low: no, medium: no, high: no },
  },
};

/** What `client.models.list()` returns: something to loop over. */
export async function* pages(models: object[]) {
  yield* models;
}
