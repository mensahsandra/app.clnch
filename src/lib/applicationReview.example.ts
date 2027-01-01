export const EXAMPLE_REVIEW = {
  base: {
    heading: 'EXAMPLE base CV',
    sections: [
      {
        id: 'experience',
        title: 'Experience',
        bullets: [{ id: 'base-1', text: 'EXAMPLE: Worked on a campus energy audit project.' }],
      },
    ],
  },
  proposed: {
    heading: 'EXAMPLE tailored CV',
    sections: [
      {
        id: 'experience',
        title: 'Experience',
        bullets: [
          {
            id: 'b1',
            text: 'EXAMPLE: Supported a campus energy audit project.',
            sourceIds: ['profile.experience.0'],
          },
        ],
      },
    ],
  },
  provenance: { b1: ['profile.experience.0'] },
  needsInput: [
    {
      text: 'EXAMPLE unsupported claim: led a national grid programme',
      reason: 'No source fact supports this bullet.',
    },
  ],
  facts: [{ id: 'profile.experience.0', text: 'EXAMPLE: Worked on a campus energy audit project.' }],
};
