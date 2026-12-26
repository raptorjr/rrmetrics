# Starting a new RR Metrics AI development session

Use this as the first message when opening a new ChatGPT development thread or starting another AI coding session:

> We are continuing development of **RR Metrics** in `raptorjr/rrmetrics`.
>
> Before proposing or changing anything, read the repository's `AGENTS.md` and the sections of `docs/AI-DEVELOPMENT-GUIDE.md` that apply to the task. Also read the relevant feature/design documentation and inspect the current `development` branch, working tree, recent commits, and CI. Do not rely on previous chat summaries as proof of the current repository state.
>
> Follow the repository instructions and the established working agreement: work autonomously in meaningful batches, give updates at milestones, preserve existing behaviour and data, document meaningful changes in GitHub, run relevant tests/type checks/builds, verify CI, and do not deploy to Unraid unless I explicitly ask.
>
> First report the verified current state and the most useful next step. If you need more context, search the repository and its documentation before asking me to repeat decisions already recorded there.

Current passkey/device authentication work: [Device authentication checkpoint](DEVICE-AUTHENTICATION.md).

Shared Babylon tooling and environment instructions are maintained in [Babylon Development](https://github.com/raptorjr/babylon-development). Read its shared instructions and project registry at the start of a Babylon session, then follow this repository’s project-specific rules.

## Session checklist

- [ ] Read `AGENTS.md`.
- [ ] Read the sections of `docs/AI-DEVELOPMENT-GUIDE.md` that apply to the task.
- [ ] Read relevant feature documentation and design references.
- [ ] Start from the latest `development`, on a dedicated branch; inspect working tree and latest commits.
- [ ] Inspect current implementation and relevant tests.
- [ ] Check CI before treating prior work as complete.
- [ ] Record durable new decisions in the repository, not only in chat.
