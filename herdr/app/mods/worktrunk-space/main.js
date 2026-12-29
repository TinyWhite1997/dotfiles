import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { checking, closeOverlay, exec, focused, panes, props, run, spaces, theme } from "herdr";

export default class WorktrunkSpace extends View {
  init(_props, cx) {
    const focus = focused();
    this.error = "";
    this.branch = "";
    this.commit = null;
    this.fetching = false;
    this.busy = false;
    this.input = InputState.new({ placeholder: "branch-name" });
    this.input.on("change", (_event, cx) => {
      if (this.fetching || this.commit) this.error = "";
      cx.notify();
    });
    this.input.on("submit", (_event, cx) => this.submit(cx));
    this.handle = cx.focus_handle();
    this.handle.focus();
    this.input.focus();
    if (checking()) return;
    const space = spaces().find(space => space.id === focus?.space) ?? spaces().find(space => space.active);
    if (!space) {
      this.error = "Select a space in a Git repository first.";
      return;
    }
    this.machine = space.machine;
    const tabs = new Set(space.tabs.map(tab => tab.id));
    this.folder = (focus?.space === space.id && focus.cwd)
      || panes().find(pane => tabs.has(pane.tab) && pane.cwd)?.cwd
      || space.folder;
    // Worktrunk is git-wt on Windows; wt there belongs to Windows Terminal.
    this.command = /^(?:[A-Za-z]:[\\/]|\\\\)/.test(this.folder) ? "git-wt" : "wt";
    this.fetching = true;
    cx.timer.after(100, () => this.input.focus());
    cx.spawn(async (cx) => {
      try {
        this.commit = await this.prepare();
      } catch (error) {
        this.error = String(error);
        this.busy = false;
      }
      this.fetching = false;
      if (this.commit && this.busy) await this.work(cx);
      cx.notify();
    });
  }

  submit(cx) {
    if (this.busy || (!this.fetching && !this.commit)) return;
    const suffix = this.input.value().trim();
    if (!suffix) {
      this.error = "Enter a branch name after weikai/.";
      cx.notify();
      return;
    }
    this.branch = `weikai/${suffix}`;
    this.busy = true;
    this.error = "";
    cx.notify();
    if (!this.fetching) cx.spawn(async (cx) => this.work(cx));
  }

  async work(cx) {
    try {
      await this.create();
      closeOverlay(props().overlay);
    } catch (error) {
      this.error = String(error);
      this.busy = false;
      this.input.focus();
    }
    cx.notify();
  }

  async execute(command, args) {
    const result = await exec(command, args, { cwd: this.folder, on: this.machine, timeout: 600_000 });
    if (result.code !== 0) throw new Error(result.stderr.trim() || result.stdout.trim() || `${command} exited with code ${result.code}.`);
    return result.stdout;
  }

  async prepare() {
    const base = (await this.execute(this.command, ["config", "state", "default-branch"])).trim();
    const [remote, ref] = (await this.execute("git", [
      "for-each-ref", "--format=%(upstream:remotename)%00%(upstream:remoteref)", `refs/heads/${base}`,
    ])).trim().split("\0");
    if (!remote || !ref) throw new Error(`Default branch ${base} needs a remote upstream before creating a worktree.`);
    const folder = await this.worktree(base);
    if (folder) {
      await this.execute("git", ["-C", folder, "pull", "--ff-only", "--no-tags", remote, ref]);
    } else {
      await this.execute("git", ["fetch", "--no-tags", remote, `${ref}:refs/heads/${base}`]);
    }
    return (await this.execute("git", ["rev-parse", "--verify", `refs/heads/${base}^{commit}`])).trim();
  }

  async worktree(branch) {
    const list = await this.execute("git", ["worktree", "list", "--porcelain", "-z"]);
    const fields = list.split("\0\0").map(block => block.split("\0"))
      .find(fields => fields.includes(`branch refs/heads/${branch}`));
    return fields?.find(field => field.startsWith("worktree "))?.slice(9);
  }

  async create() {
    await this.execute(this.command, ["switch", "-c", this.branch, "--base", this.commit, "--no-cd", "--yes"]);
    const folder = await this.worktree(this.branch);
    if (!folder) throw new Error(`Created ${this.branch}, but could not find its worktree directory.`);
    run("space.new", { name: this.branch, folder, machine: this.machine ?? "", focus: true });
  }

  render() {
    const t = theme();
    const disabled = this.busy || (!this.fetching && !this.commit);
    return v_flex().id("worktrunk-space").track_focus(this.handle)
      .on_key_down((event, cx) => {
        if (event.key === "escape") {
          closeOverlay(props().overlay);
          cx.stop_propagation();
        }
      })
      .p(20).gap(12).bg(t.popover).text_size(13)
      .child(div().font_semibold().text_color(t.foreground).child("New Worktrunk space"))
      .child(h_flex().h(38).px(10).gap(2).items_center().rounded(8).border_1().border_color(t.input).bg(t.background)
        .child(div().text_color(t.muted).child("weikai/"))
        .child(Input.new(this.input).flex_1().h_full().text_color(t.foreground).disabled(disabled)))
      .child(div().text_color(this.error ? t.blocked : t.muted)
        .child(this.error || (this.fetching
          ? `Updating the local default branch on ${this.machine ?? "this computer"}...`
          : this.busy ? `Creating ${this.branch}...` : "Local default branch updated. Enter a name to create.")))
      .child(h_flex().items_center().justify_between()
        .child(div().text_size(11).text_color(t.dim).child("Enter: create  Esc: cancel"))
        .child(div().id("create-worktrunk-space").px(14).py(7).rounded(6).bg(t.solid).text_color(t.solid_foreground)
          .disabled(disabled).opacity(disabled ? 0.5 : 1).cursor_pointer()
          .on_click((_event, cx) => this.submit(cx))
          .child(this.busy ? (this.fetching ? "Waiting..." : "Creating...") : "Create")));
  }
}
