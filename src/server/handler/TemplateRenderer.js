const Handlebars = require('handlebars');

const {loggerFactory} = require('../logger/log4js');

const logger = loggerFactory('TemplateRenderer');

// Sources whose template is the real SendGrid template, not the generic stub.
const REAL_TEMPLATE_SOURCES = ['upstream', 'cache', 'stale'];

const activeVersionOf = (template) => {

  const versions = template?.versions ?? [];

  return versions.find(version => version.active === 1);
};

const render = (source, data) => {

  if (!source) {
    return undefined;
  }

  return Handlebars.compile(source)(data);
};

/**
 * Fills a dynamic template mail with its template, the way SendGrid builds the
 * email it delivers, so the inbox can show the email's design.
 *
 * The rendered HTML, text and subject are added to the mail; the template id
 * and dynamic template data stay as they were sent. Mails are left unchanged
 * when they carry their own content, have more than one personalization, or no
 * real template is available (no template API key, unknown template).
 */
class TemplateRenderer {

  #templateHandler;

  constructor(templateHandler) {

    this.#templateHandler = templateHandler;
  }

  async render(mail) {

    const personalizations = mail.personalizations ?? [];

    if (!mail.template_id || mail.content || personalizations.length !== 1) {
      return mail;
    }

    try {

      const {status, body, source} = await this.#templateHandler.getTemplate(mail.template_id);

      if (status !== 200 || !REAL_TEMPLATE_SOURCES.includes(source)) {
        return mail;
      }

      const version = activeVersionOf(body);

      if (!version) {
        logger.warn(`Template ${mail.template_id} has no active version, mail kept unrendered.`);
        return mail;
      }

      const data = personalizations[0].dynamic_template_data ?? {};

      const html = render(version.html_content, data);
      const text = render(version.plain_content, data);
      const subject = render(version.subject, data);

      const content = [];

      if (text !== undefined) {
        content.push({type: 'text/plain', value: text});
      }

      if (html !== undefined) {
        content.push({type: 'text/html', value: html});
      }

      if (content.length === 0) {
        return mail;
      }

      return {
        ...mail,
        subject: mail.subject ?? subject,
        content,
      };

    } catch (error) {
      logger.warn(`Failed to render template ${mail.template_id}: ${error.message}`);
      return mail;
    }
  }
}

module.exports = TemplateRenderer;
