"""Bake the three existing wallpaper studies offline, never on the cluster."""
import base64
from pathlib import Path
from playwright.sync_api import sync_playwright

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome")
    page = browser.new_page()
    for name in ("prisma", "fluxo", "matriz"):
        image = page.evaluate("""name => {
        var canvas = document.createElement("canvas");
        canvas.width = 1920;
        canvas.height = 720;
        var ctx = canvas.getContext("2d");
        ctx.translate(960, 0);
        // Bake at panel scale so the native layer and WebView match exactly.
        ctx.scale(2.74, 1);
        ctx.fillStyle = "#000";
        ctx.fillRect(-960,0,1920,720);
        function pool(x,y,w,h,color) {
            ctx.save();
            ctx.translate(x,y);
            ctx.scale(w,h);
            var shade = ctx.createRadialGradient(0,0,0,0,0,1);
            shade.addColorStop(0,color);
            shade.addColorStop(1,"transparent");
            ctx.fillStyle = shade;
            ctx.fillRect(-1,-1,2,2);
            ctx.restore();
        }
        if (name === "prisma") {
            pool(0,375,410,385,"#122130");
            // Oblique overlapping brushed surfaces, each lit along one cut.
            ctx.save();
            ctx.translate(0,380);
            ctx.rotate(.63);
            [-316,-247,-198,-167,105,178,217,305].forEach(function (x,i) {
                var shade = ctx.createLinearGradient(x,0,x+92,0);
                shade.addColorStop(0,i%3 ? "#273b50" : "#375e7c");
                shade.addColorStop(.04,"#162639");
                shade.addColorStop(1,"#03091600");
                ctx.fillStyle = shade;
                ctx.fillRect(x,-660,92,1320);
                ctx.fillStyle = i%3 ? "#a0cfee47" : "#8cdaffd6";
                ctx.fillRect(x,-660,1.6,1320);
            });
            ctx.restore();
            pool(0,337,256,210,"#010408e6");
        } else if (name === "fluxo") {
            pool(-170,433,320,191,"#064852");
            pool(152,485,331,170,"#152e77");
            var ink = ctx.createLinearGradient(-265,0,265,0);
            ink.addColorStop(0,"#41dfd3");
            ink.addColorStop(.48,"#93daff");
            ink.addColorStop(1,"#767afd");
            ctx.strokeStyle = ink;
            for (var n=0;n<46;n++) {
                ctx.globalAlpha = .13+.5*Math.pow(Math.cos(n*.13),6);
                ctx.beginPath();
                ctx.moveTo(-370,242+n*6);
                ctx.bezierCurveTo(-155,220+n*10,90,747-n*7,370,270+n*4);
                ctx.stroke();
            }
            ctx.globalAlpha = 1;
            pool(0,339,209,142,"#020712e6");
        } else {
            pool(0,486,350,212,"#153251");
            for (var row=0;row<30;row++) {
                for (var col=-20;col<=20;col++) {
                    var x = col*18 + row%2*9, y = 229+row*13;
                    var strength = Math.exp(-Math.pow((y-549+Math.abs(x)*.54)/90,2));
                    var k = .5+.5*Math.sin(71*col+row*137);
                    ctx.globalAlpha = (.04+strength*.48)*(.15+.85*k);
                    ctx.fillStyle = k>.92 ? "#bdeaff" : "#3892d9";
                    ctx.beginPath();
                    ctx.moveTo(x,y); ctx.lineTo(x+11,y); ctx.lineTo(x+6,y+7); ctx.lineTo(x-5,y+7);
                    ctx.fill();
                }
            }
            ctx.globalAlpha = 1;
        }
        var sides = ctx.createLinearGradient(-350,0,350,0);
        sides.addColorStop(0,"#000");
        sides.addColorStop(.24,"transparent");
        sides.addColorStop(.76,"transparent");
        sides.addColorStop(1,"#000");
        ctx.fillStyle = sides;
        ctx.fillRect(-960,0,1920,720);
        var fade = ctx.createLinearGradient(0,75,0,720);
        fade.addColorStop(0,"#000");
        fade.addColorStop(.29,"transparent");
        fade.addColorStop(.8,"transparent");
        fade.addColorStop(1,"#000");
        ctx.fillStyle = fade;
        ctx.fillRect(-960,0,1920,720);
        return canvas.toDataURL("image/webp", .94).split(",")[1];
    }""", name)
        Path(__file__).with_name(name + ".webp").write_bytes(base64.b64decode(image))
    browser.close()
