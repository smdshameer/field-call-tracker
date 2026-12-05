/**
 * Basic tests by equipment: outside checks only, nothing is opened and no board-level work.
 * These are general drafts; the Reporting Head replaces them with the company's approved steps (OEM handling).
 */
(function () {
  // [key, label, words that point to it, draft steps] - the first match wins
  const TYPES = [
    ['ups', 'UPS and battery', /\bups\b|batter|power back/i, ['Check for smoke, burning smell or swollen battery. If found: switch off, unplug and stop', 'Note the make and serial number', 'Check the wall socket has power', 'Check the UPS input cable and switch', 'Note the lights, beeps and any message on the UPS', 'Reduce the load to one computer and switch on again', 'Leave to charge for a while, then test the backup']],
    ['electrical', 'Stabiliser and power supply', /stabili|earth|\bmcb\b|socket|electric|voltage/i, ['Check for burning smell, sparks or shock. If found: switch off at the mains and stop', 'Check the MCB has not tripped (report it if it trips again)', 'Check the socket with a device known to work', 'Check plugs and cables for visible damage', 'Do not touch wiring; ask the school for an electrician']],
    ['projector', 'Projector', /project|\blamp\b/i, ['Check the power cable and the light on the projector', 'Check the remote batteries', 'Select the correct input (HDMI or VGA)', 'Check the video cable at both ends, try a spare', 'Clean the air filter and lens from outside', 'Note the warning lights (lamp, temperature)']],
    ['board', 'Smart board and interactive panel', /smart\s*board|interactive|\bpanel\b|touch|\bifp\b|\bio\s?box|kyan/i, ['Check the power cable and switch', 'Restart the board and the computer', 'Check the HDMI and USB (touch) cables', 'Select the correct input', 'If locked or asking for a login, note the exact message', 'Test touch at the four corners']],
    ['network', 'Network and internet', /internet|network|\blan\b|wi-?fi|modem|router|\bswitch\b|d-?link|connectivity/i, ['Check the modem, router and switch have power', 'Note which lights are on', 'Reseat the network cables', 'Restart the router, wait two minutes', 'Check whether any computer has internet', 'Note the provider and the line or account number']],
    ['audio', 'Headphone, microphone and speaker', /head\s?(phone|set)|\bmic|speaker|audio|sound/i, ['Check the plug is in the correct port', 'Try the headphone or speaker on another computer', 'Check the volume and that it is not muted', 'Check the selected sound device in settings', 'Look for a broken wire or plug']],
    ['camera', 'Camera', /camera|cctv|web\s?cam/i, ['Check the camera has power', 'Check the cable at both ends', 'Restart the camera or recorder', 'Clean the lens', 'Check it appears on the viewing screen']],
    ['input', 'Keyboard and mouse', /key\s?board|\bmouse\b/i, ['Reseat the plug, try another USB port', 'Try the keyboard or mouse on another computer', 'Check batteries if wireless', 'Clean it and check for stuck keys']],
    ['cpu', 'Computer (CPU)', /\bcpu\b|\bboot|windows|thin client|\bn[- ]?computing/i, ['Check the power cable and rear switch', 'Note the lights, fan and any beeps', 'Disconnect USB devices and start again', 'Check the monitor cable', 'Note any message on the screen']],
    ['monitor', 'Monitor', /monitor|display|screen|\bhdmi\b|\bvga\b/i, ['Check the monitor power cable and light', 'Reseat the HDMI or VGA cable at both ends', 'Select the correct input', 'Try another cable, or the monitor on another computer', 'Note lines, flicker or physical damage and take a photo']],
    ['software', 'Software and login', /software|log\s?in|password|\block|install|\bos\b|update/i, ['Note the exact message and take a photo', 'Restart the computer', 'Check the date and time', 'Check whether it happens on other computers', 'Do not reinstall or reset without approval']],
    ['general', 'Other equipment', /computer|system|\bpc\b|power/i, ['Check power and cables', 'Restart the equipment', 'Check whether it works elsewhere', 'Note the make, serial number and message', 'Take a photo']],
  ];
  const byKey = new Map(TYPES.map(([key, label, words, steps]) => [key, { key, label, words, steps }]));

  const detect = (text) => (TYPES.find(([, , words]) => words.test(String(text || ''))) || TYPES[TYPES.length - 1])[0];

  window.checklists = {
    types: TYPES.map(([key, label]) => ({ key, label })),
    label: (key) => (byKey.get(key) || byKey.get('general')).label,
    draft: (key) => (byKey.get(key) || byKey.get('general')).steps,
    detect,
  };
})();
