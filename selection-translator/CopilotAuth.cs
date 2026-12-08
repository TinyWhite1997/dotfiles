namespace SelectionTranslator
{
    public sealed class NativeCopilotAuth
    {
        readonly string nodePath, scriptPath, runtimePath;

        public NativeCopilotAuth(string nodePath, string scriptPath, string runtimePath)
        {
            this.nodePath = nodePath; this.scriptPath = scriptPath; this.runtimePath = runtimePath;
        }

        public async Task<string> ReadTokenAsync(CancellationToken cancellation)
        {
            cancellation.ThrowIfCancellationRequested();
            var info = new ProcessStartInfo(nodePath, "\"" + scriptPath + "\" \"" + runtimePath + "\"") {
                UseShellExecute = false, CreateNoWindow = true,
                RedirectStandardOutput = true, RedirectStandardError = true,
                StandardOutputEncoding = Encoding.UTF8, StandardErrorEncoding = Encoding.UTF8
            };
            using (var process = new Process { StartInfo = info })
            {
                process.Start();
                using (var abort = cancellation.Register(() => { if (!process.HasExited) process.Kill(); }))
                {
                    var output = process.StandardOutput.ReadToEndAsync();
                    var errors = process.StandardError.ReadToEndAsync();
                    await Task.Run(() => process.WaitForExit()).ConfigureAwait(false);
                    string token = (await output.ConfigureAwait(false)).Trim();
                    string errorCode = (await errors.ConfigureAwait(false)).Trim();
                    cancellation.ThrowIfCancellationRequested();
                    if (process.ExitCode != 0 || String.IsNullOrWhiteSpace(token))
                    {
                        string message;
                        switch (errorCode)
                        {
                            case "AUTH_RUNTIME_LOAD_FAILED": message = "无法加载 Copilot CLI 原生运行时，请检查运行时路径及其与 Node.js 的架构是否匹配。"; break;
                            case "AUTH_API_UNSUPPORTED": message = "当前 Copilot CLI 的登录接口不受支持，请更新划词翻译工具。"; break;
                            case "AUTH_LOGIN_REQUIRED": message = "未找到 Copilot CLI 登录，请先在 CLI 中登录。"; break;
                            case "AUTH_ACCOUNT_UNSUPPORTED": message = "划词翻译仅支持 Copilot CLI 当前选中的 github.com 用户登录。"; break;
                            case "AUTH_TOKEN_UNAVAILABLE": message = "无法读取当前账号的 Copilot CLI 凭据，请在 CLI 中重新登录。"; break;
                            default: message = "读取 Copilot CLI 登录失败，请确认 CLI 登录可用；若 CLI 已升级，请更新划词翻译工具。"; break;
                        }
                        throw new InvalidOperationException(message);
                    }
                    return token;
                }
            }
        }
    }
}
