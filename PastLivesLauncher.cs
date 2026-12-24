using System.Diagnostics;
using System.IO;

class Program {
    static void Main() {
        var dir = Path.GetDirectoryName(System.Reflection.Assembly.GetExecutingAssembly().Location);
        var psi = new ProcessStartInfo {
            FileName = Path.Combine(dir, "node_modules\\.bin\\electron.cmd"),
            Arguments = ".",
            WorkingDirectory = dir,
            UseShellExecute = false,
            CreateNoWindow = true
        };
        Process.Start(psi);
    }
}
