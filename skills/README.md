# Skills for coding agents

This folder holds skills that let a coding agent drive pdg. They are not used by pdg itself. To use one, copy its folder into the `.claude/skills/` folder of the project you work in, or into `~/.claude/skills/` to use it in every project:

```
cp -r skills/pdg-demo ~/.claude/skills/
```

- `pdg-demo`: make or update a narrated demo video. The agent runs pdg from your pdg checkout, so tell it where that is.

See `docs/agents.md` for the error codes, `doctor --json` and `capabilities` that the skill relies on.
