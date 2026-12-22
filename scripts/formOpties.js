// Vult de keuzelijst 'groep' met wat de server teruggeeft als er ?code=... in de link staat.
// Zonder code, of met een onbekende code, blijft het gewone formulier staan.
document.addEventListener('DOMContentLoaded', function () {
    const code = new URLSearchParams(window.location.search).get('code');
    const form = document.getElementById('inschrijfForm');
    const groep = document.getElementById('groep');
    if (!code || !form || !groep) return;

    const gewoneOpties = Array.from(groep.options);

    function toonOpties(opties) {
        groep.replaceChildren(...opties);
        // Laat de formuliercontrole opnieuw lopen
        groep.dispatchEvent(new Event('change', { bubbles: true }));
    }

    // Lege waarde: versturen kan pas als de server geantwoord heeft
    toonOpties([new Option('Laden...', '', true, true)]);

    fetch(form.action + '?code=' + encodeURIComponent(code))
        .then(function (response) {
            if (!response.ok) throw new Error('Netwerkfout');
            return response.json();
        })
        .then(function (data) {
            if (!data.groep) {
                toonOpties(gewoneOpties);
                return;
            }
            const veld = document.createElement('input');
            veld.type = 'hidden';
            veld.name = 'code';
            veld.value = code;
            form.appendChild(veld);
            toonOpties([new Option(data.groep, data.groep, true, true)]);
        })
        .catch(function (error) {
            console.error(error);
            toonOpties([new Option('Laden mislukt, herlaad de pagina', '', true, true)]);
        });
});
