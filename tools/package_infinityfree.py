"""Build a fresh deployment archive without local accounts, credentials or uploads."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

root = Path(__file__).resolve().parents[1]
archive = root / "SkillVerse-InfinityFree.zip"
files = ["index.html", "index.php", "app.js", "styles.css", "config/db.php", "config/database.php"]
files += [f"api/{name}.php" for name in (
    "auth", "avatar", "dashboard", "messages", "notifications",
    "profile", "requests", "skills",
)]
files += ["assets/campus-exchange.webp", "assets/skillverse-preview.jpg"]
files += ["assets/fonts/" + name for name in (
    "sans.woff2", "serif-normal.woff2", "serif-italic.woff2",
    "dmsans-LICENSE.txt", "instrumentserif-LICENSE.txt",
)]
files += [f"assets/skills/{name}.svg" for name in (
    "c", "excel", "figma", "git", "java", "php", "python", "react", "responsive", "sql",
)]

with ZipFile(archive, "w", compression=ZIP_DEFLATED) as package:
    for file in files:
        package.write(root / file, "htdocs/" + file)
    package.write(root / "config/hosting.example.php", "htdocs/config/hosting.php")
    package.write(root / "database/schema.sql", "schema.sql")
    # Only deploy the routing and access rules. The local Apache configuration
    # includes Require local and server-specific options for XAMPP.
    rules = (root / ".htaccess").read_text(encoding="utf-8")
    hosted = [line for line in rules.splitlines() if line.startswith("Rewrite")]
    hosted.append(r"RewriteRule \.(sql|ini|log|bak|pem|key|env|zip)$ - [F,NC]")
    package.writestr("htdocs/.htaccess", "\n".join(hosted) + "\n")

print(archive)
