# Protect the production branch

In GitHub open **Settings > Branches > Add branch protection rule** (or **Settings > Rules > Rulesets**), target `main`, and enable:

1. Require a pull request before merging.
2. Require status checks to pass before merging.
3. Select **Validate static site** and **Browser gameplay and mobile** as required checks, after both have appeared on a pull request.
4. Require branches to be up to date before merging (recommended).
5. Do not allow force pushes or deletions.
6. Apply rules to administrators too, if desired.

Note: branch protection is a repository setting and cannot be activated by committing this documentation. Verify the rule is active in GitHub settings.
