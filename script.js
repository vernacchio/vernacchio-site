const menu = document.querySelector('#mobile-menu');
const menuLinks = document.querySelector('.navbar__menu');

if (menu && menuLinks) {
    menu.addEventListener('click', function () {
        menu.classList.toggle('is-active');
        menuLinks.classList.toggle('active');
    });
}

// Duplicate the logo track only when the rotating logos block exists.
const rotatingTrack = document.querySelector('.rotating-logos__track');
const rotatingContainer = document.querySelector('.rotating-logos');

if (rotatingTrack && rotatingContainer) {
    const logos = rotatingTrack.cloneNode(true);
    rotatingContainer.appendChild(logos);
}
