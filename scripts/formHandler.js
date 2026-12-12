document.addEventListener('DOMContentLoaded', function() {
    const form = document.getElementById('inschrijfForm');
    const responseMessage = document.getElementById('responseMessage');
    const submitButton = document.getElementById('submitButton');
    const originalButtonText = submitButton ? submitButton.textContent : 'Verstuur inschrijving (Vul eerst alles correct in)';

    // Eén unieke ID per inschrijving, gebruikt door Apps Script om dubbele
    // verzendingen (bv. door een netwerk-/CORS-hikje of dubbelklik) te herkennen en te negeren.
    // Na een geslaagde inschrijving zonder doorsturen wordt een nieuwe ID gemaakt,
    // zodat een tweede inschrijving op dezelfde pagina niet als dubbel gezien wordt.
    let submissionId = crypto.randomUUID();

    // Elke keer dat de pagina getoond wordt (ook via de "terug"-knop of een refresh)
    // begint het formulier volledig leeg. Zo denkt niemand dat zijn vorige inschrijving
    // niet gelukt is omdat zijn gegevens er nog staan.
    window.addEventListener('pageshow', function(event) {
        // Pagina uit het browsergeheugen (terug-knop): knop en melding herstellen
        if (event.persisted) {
            if (submitButton) {
                submitButton.disabled = false;
                submitButton.textContent = originalButtonText;
            }
            if (responseMessage) responseMessage.style.display = 'none';
        }

        submissionId = crypto.randomUUID();

        if (form) {
            form.reset();
            // Laat andere scripts (bv. wkndForm.js) weten dat de keuzes leeg zijn,
            // zodat verborgen blokken (UiTPAS, fiscale gegevens) ook weer verdwijnen.
            form.querySelectorAll('select, input[type="checkbox"], input[type="radio"]').forEach(function(el) {
                el.dispatchEvent(new Event('input', { bubbles: true }));
                el.dispatchEvent(new Event('change', { bubbles: true }));
            });
        }
    });

    if (form) {
        form.addEventListener('submit', function(event) {
            // DIT IS CRUCIAAL: Dit voorkomt dat je naar die lelijke zwarte Google pagina gaat
            event.preventDefault();

            if (submitButton) {
                submitButton.disabled = true;
                submitButton.innerHTML = 'Aan het verzenden <span class="spinner-border spinner-border-sm me-2" role="status" aria-hidden="true"></span>';
            }

            const formData = new FormData(form);
            formData.append('submissionId', submissionId);

            // Validatie geboortedatum (indien het veld bestaat en ingevuld is)
            const geboortedatum = formData.get('geboortedatum');
            const datumRegex = /^\d{2}\/\d{2}\/\d{4}$/;

            if (geboortedatum && !datumRegex.test(geboortedatum)) {
                responseMessage.style.display = 'block';
                responseMessage.classList.remove('alert-success');
                responseMessage.classList.add('alert-danger');
                responseMessage.textContent = 'Voer je geboortedatum in als dd/mm/jjjj.';

                if (submitButton) {
                    submitButton.disabled = false;
                    submitButton.textContent = 'Verstuur inschrijving';
                }
                responseMessage.scrollIntoView({ behavior: 'smooth', block: 'center' });
                return;
            }

            fetch(form.action, {
                method: 'POST',
                body: formData
            })
            .then(response => {
                if (response.ok) return response.text();
                throw new Error('Netwerkfout');
            })
            .then(data => {
                // Foutmelding van Apps Script (validatie of een fout in het script zelf)
                if (data.startsWith("Fout bij validatie") || data.startsWith("Er is een fout")) {
                    responseMessage.style.display = 'block';
                    responseMessage.classList.remove('alert-success');
                    responseMessage.classList.add('alert-danger');
                    responseMessage.textContent = data;
                    responseMessage.scrollIntoView({ behavior: 'smooth', block: 'center' });

                    // Knop herstellen bij een fout
                    if (submitButton) {
                        submitButton.disabled = false;
                        submitButton.textContent = 'Verstuur inschrijving';
                    }
                    return;
                }

                // GEEN FOUTEN? Kijk of we moeten doorsturen!
                const redirectUrl = form.getAttribute('data-redirect');

                if (redirectUrl) {
                    // JA: Stuur door naar de bedankt-pagina
                    window.location.href = redirectUrl;
                } else {
                    // NEE: Blijf hier en toon bericht (als fallback)
                    responseMessage.style.display = 'block';
                    responseMessage.classList.remove('alert-danger');
                    responseMessage.classList.add('alert-success');
                    responseMessage.textContent = "Bedankt! Je inschrijving is goed ontvangen.";
                    form.reset();
                    submissionId = crypto.randomUUID(); // nieuwe ID voor een eventuele volgende inschrijving
                    responseMessage.scrollIntoView({ behavior: 'smooth', block: 'center' });

                    if (submitButton) {
                        submitButton.disabled = false;
                        submitButton.textContent = 'Verstuur inschrijving';
                    }
                }
            })
            .catch(error => {
                console.error('Error:', error);
                responseMessage.style.display = 'block';
                responseMessage.classList.remove('alert-success');
                responseMessage.classList.add('alert-danger');
                responseMessage.textContent = 'Er ging iets mis. Probeer het later opnieuw.';

                // Knop herstellen als het internet uitvalt
                // (zelfde submissionId blijft, dus opnieuw proberen geeft geen dubbele rij)
                if (submitButton) {
                    submitButton.disabled = false;
                    submitButton.textContent = 'Verstuur inschrijving';
                }
            });
        });
    }
});
