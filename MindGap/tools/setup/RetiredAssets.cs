using System;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;

namespace Setup
{
    // Inno overwrites current files but leaves the previous build's hashed bundles.
    // Never enumerate or delete a directory. Only consider a single generated leaf
    // named by both old inventories, after checking the installed inventory itself.
    sealed class RetiredAssets
    {
        static readonly Regex Record = new Regex(
            @"\[""assets/([A-Za-z0-9_][A-Za-z0-9_.-]{0,95}-[A-Za-z0-9_-]{8}\.(?:css|js))"",([0-9]{1,8}),""([0-9a-f]{96})"",(?:true|false)\]");
        readonly string root, inventory, worker;

        RetiredAssets(string path)
        {
            root = Path.GetFullPath(path);
            inventory = Encoding.UTF8.GetString(Read("install-files.json"));
            worker = Encoding.UTF8.GetString(Read(@"app\mindgap-sw.js"));
        }

        byte[] Read(string name)
        {
            var path = Path.Combine(root, name);
            Program.CheckPath(path);
            if (new FileInfo(path).Length > 1048576) throw new IOException();
            return File.ReadAllBytes(path);
        }

        internal static RetiredAssets BeforeInstall(string path)
        {
            if (string.IsNullOrEmpty(path) || !Regex.IsMatch(path, @"^[A-Za-z]:\\[^\\]")) return null;
            try
            {
                var previous = new RetiredAssets(path);
                if (previous.inventory.Contains("\"MindGap.exe\"") &&
                    previous.worker.StartsWith("'use strict';\nconst build={\"version\":", StringComparison.Ordinal))
                    return previous;
            }
            catch (IOException) { }
            catch (ArgumentException) { }
            catch (NotSupportedException) { }
            catch (UnauthorizedAccessException) { }
            return null;
        }

        static string Hex(byte[] bytes) { return BitConverter.ToString(bytes).Replace("-", ""); }

        internal void AfterInstall()
        {
            try
            {
                var bytes = Read("install-files.json");
                using (var hash = SHA256.Create())
                    if (Hex(hash.ComputeHash(bytes)) != Package.InventoryHash) return;
                var current = Encoding.UTF8.GetString(bytes);
                if (current == inventory) return;
                foreach (Match record in Record.Matches(worker))
                {
                    var leaf = record.Groups[1].Value;
                    var entry = "\"app/assets/" + leaf + "\"";
                    if (!inventory.Contains(entry) || current.IndexOf(entry, StringComparison.OrdinalIgnoreCase) >= 0)
                        continue;
                    var path = Path.Combine(root, @"app\assets", leaf);
                    try
                    {
                        Program.CheckPath(path);
                        using (var file = File.OpenRead(path))
                        using (var hash = SHA384.Create())
                        {
                            if (file.Length != long.Parse(record.Groups[2].Value) ||
                                !Hex(hash.ComputeHash(file)).Equals(record.Groups[3].Value, StringComparison.OrdinalIgnoreCase))
                                continue;
                        }
                        Program.CheckPath(path);
                        File.Delete(path);
                    }
                    catch (IOException) { } // Keep missing, linked, locked or changed resources.
                    catch (UnauthorizedAccessException) { }
                }
            }
            catch (IOException) { }
            catch (UnauthorizedAccessException) { }
            catch (CryptographicException) { }
        }
    }
}
