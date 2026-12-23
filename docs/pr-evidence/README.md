# PR evidence

Screenshots for pull requests go here, one folder per change, as the PR and
commit rules describe. PR bodies link to them at a fixed commit, so a folder
can be removed once its PR has merged without breaking the PR's images.

The folders from before 2026-12-20 were removed to keep the checkout small.
Docs that name one, such as `docs/pr-evidence/w2-3-acceptance/`, still point
to the right files at commit `0bd05f4ee`:

```bash
git show 0bd05f4ee:docs/pr-evidence/<folder>/<file> > <file>
```
