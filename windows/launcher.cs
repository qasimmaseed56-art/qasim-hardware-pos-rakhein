// MeezanPOS.exe: what the desktop icon opens. Starts shop.mjs without a black window and says in plain words when it fails.
// Built in .github/workflows/windows.yml with the C# compiler that is part of Windows.
using System;
using System.Diagnostics;
using System.IO;
using System.Windows.Forms;

static class Launcher
{
    [STAThread]
    static int Main()
    {
        string home = AppDomain.CurrentDomain.BaseDirectory;
        string log = Path.Combine(home, "logs", "shop.log");
        try
        {
            var start = new ProcessStartInfo(Path.Combine(home, "node", "MeezanServer.exe"), "--no-warnings \"" + Path.Combine(home, "app", "shop.mjs") + "\"")
            {
                UseShellExecute = false,
                CreateNoWindow = true,
                WorkingDirectory = home,
            };
            using (var p = Process.Start(start))
            {
                p.WaitForExit();
                // 0: closed as usual. -1 and 1: ended from outside (an update, Windows shutting down) after it had started.
                if (p.ExitCode == 3)
                    Say("Port 3000 par koi doosra program chal raha hai. Agar purana software (kaali window) khula hai to usay band karein, phir dobara kholein.");
                else if (p.ExitCode != 0 && (DateTime.Now - p.StartTime).TotalSeconds < 70)
                    Say("Software nahi chala. Is file ki photo ya file bhej dein:\n" + log);
                return p.ExitCode;
            }
        }
        catch (Exception e)
        {
            Say("Software nahi chala: " + e.Message);
            return 1;
        }
    }

    static void Say(string text)
    {
        if (Environment.GetEnvironmentVariable("MEEZAN_QUIET") != "1")
            MessageBox.Show(text, "Meezan POS", MessageBoxButtons.OK, MessageBoxIcon.Warning);
    }
}
