# Bio-Suit Space Foundry — Security Specification

## 1. Data Invariants
1. **Identity Integrity**: Every document in `suitHardwareConfigs` and `biosuitSimulationRuns` must bind `userId` strictly to `request.auth.uid` on creation, and `userId` is immutable thereafter.
2. **Privacy-by-Default**: Every newly created `biosuitSimulationRuns` document must initialize with `isPublic == false` and `publishedAt == null`.
3. **Opt-In Publishing Control**: Only the owning creator (`existing().userId == request.auth.uid`) may update a run, and updates are restricted exclusively to `['isPublic', 'publishedAt', 'updatedAt']`.
4. **PII Isolation**: No user email addresses, phone numbers, or private account details are stored in `biosuitSimulationRuns` or `suitHardwareConfigs`.
5. **Bounded Payloads & Temporal Integrity**: All strings are size-bounded, `sampleTelemetry` is bounded to `1..150` map frames, and `createdAt`/`updatedAt` must equal `request.time`.

## 2. Dirty Dozen Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Unauthenticated Create**: Creating a simulation run with `request.auth == null`.
2. **Unverified Email Create**: Creating a simulation run with `request.auth.token.email_verified == false`.
3. **Identity Spoofing**: Creating a run where `userId != request.auth.uid`.
4. **Privacy Bypass on Create**: Creating a run with `isPublic: true` directly (bypassing privacy-by-default).
5. **Shadow Field Injection**: Creating a run with an extra ghost field `isAdminApproved: true`.
6. **ID Poisoning**: Creating or reading a document with an invalid ID containing `/` or `> 128` chars.
7. **Timestamp Forgery**: Creating a run with a backdated `createdAt` not equal to `request.time`.
8. **Cross-Owner Read**: Reading another user's private run (`isPublic == false && userId != request.auth.uid`).
9. **Cross-Owner Publish**: Updating `isPublic: true` on another user's simulation run.
10. **Score Tampering on Update**: Updating `meanFeasibilityScore` or `readinessGrade` on an existing run.
11. **Unbounded Array Bomb**: Creating a run with `sampleTelemetry` exceeding 150 entries or non-map elements.
12. **Blanket Private Config Query**: Listing `suitHardwareConfigs` belonging to other users.
