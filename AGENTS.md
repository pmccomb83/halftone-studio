# Rules for AI coding agents

These rules apply to all work in this repository.

1. Before you write any code, find the GitHub issue for the task.
2. When you start work on the issue, move it to **In Progress** on the GitHub project.
3. Create a branch named `#<issue number>`. For example, issue #3 uses the branch `#3`. Do all work on that branch.
4. If the task names no issue, ask the user if an issue should be created on GitHub first. Wait for their answer before you create a branch or make a commit.
5. When you finish your work, commit your changes and push them to the feature branch.
6. After you push a new feature branch, add a comment on the GitHub issue that references the work. Use a comment like `Implemented on branch <branch> in commit <commit>`.
7. Merge every feature branch into `dev`. Never merge a feature branch into `main`. Do not merge a feature branch into `dev` until the user tells you to merge it.
8. Merging a feature branch into `dev` must not close the associated GitHub issue. Do not put a closing keyword in the pull request body for a merge into `dev`. Merging into `main` must close the associated GitHub issue. Put a closing keyword in the pull request body, for example `Closes #<issue number>`, so GitHub closes the issue when the merge happens. After the merge, check the issue. If it is still open, close it and add a comment with the merge commit.
9. Merging into `dev` must not bump the app version. Only a merge into `main` bumps the app version, except a merge that only updates `AGENTS.md`. Bump the version on the branch that merges into `main` before the merge, so the merged commit has the new version. Keep the same value in `package.json` (`version`) and `src/lib/downloads.ts` (`DESKTOP_VERSION`). Use semantic versioning: minor for a feature, patch for a bug fix, major for a breaking change. If the app version changes, after the merge create and push a git tag named `v<version>` on the merge commit, for example `v1.2.0`. Do not create a version tag when the app version does not change.
10. When you bump the app version, update the releases for Windows, Mac, and Linux with the new version number. Also add an entry for the new version at the top of `CHANGELOG` in `src/lib/changelog.ts`.
